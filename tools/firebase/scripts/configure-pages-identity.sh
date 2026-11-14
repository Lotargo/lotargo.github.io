#!/usr/bin/env bash
# Run in the owner's Google Cloud Shell only after approval of the documented IAM grant.
set -euo pipefail

project='lotargo-blog'
project_number='836385969318'
role='pagesStatsSnapshotReader'
service_account="pages-stats-reader@${project}.iam.gserviceaccount.com"
pool='github-pages'
provider='github'
work_dir=$(mktemp -d /tmp/lotargo-pages-identity.XXXXXX)

actual_number=$(gcloud projects describe "$project" --format='value(projectNumber)')
test "$actual_number" = "$project_number" || { echo 'Unexpected Google Cloud project'; exit 1; }
gcloud services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com cloudresourcemanager.googleapis.com --project="$project" --quiet --format=none

cat > "$work_dir/role.yaml" <<'YAML'
title: Pages counter snapshot reader
description: Read documents by known IDs for the Pages counter snapshot; no list or write permissions.
stage: GA
includedPermissions:
  - datastore.entities.get
YAML
if gcloud iam roles describe "$role" --project="$project" --format=json > "$work_dir/existing-role.json" 2>/dev/null; then
  python3 - "$work_dir/existing-role.json" <<'PY'
import json, sys
role = json.load(open(sys.argv[1]))
assert role.get('includedPermissions') == ['datastore.entities.get'] and not role.get('deleted') and role.get('stage') != 'DISABLED', 'Existing role differs from the approved role'
PY
else
  gcloud iam roles create "$role" --project="$project" --file="$work_dir/role.yaml" --quiet --format=none
fi

if gcloud iam service-accounts describe "$service_account" --project="$project" --format=json > "$work_dir/account.json" 2>/dev/null; then
  python3 - "$work_dir/account.json" <<'PY'
import json, sys
assert not json.load(open(sys.argv[1])).get('disabled'), 'Existing service account is disabled'
PY
else
  gcloud iam service-accounts create pages-stats-reader --project="$project" --display-name='Pages counter snapshot reader' --quiet --format=none
fi

if gcloud iam workload-identity-pools describe "$pool" --project="$project" --location=global --format=json > "$work_dir/pool.json" 2>/dev/null; then
  python3 - "$work_dir/pool.json" <<'PY'
import json, sys
pool = json.load(open(sys.argv[1]))
assert pool.get('state') == 'ACTIVE' and not pool.get('disabled'), 'Existing identity pool is not active'
PY
else
  gcloud iam workload-identity-pools create "$pool" --project="$project" --location=global --display-name='GitHub Pages snapshots' --quiet --format=none
fi

mapping='google.subject=assertion.sub,attribute.repository_id=assertion.repository_id,attribute.repository_owner_id=assertion.repository_owner_id,attribute.ref=assertion.ref,attribute.workflow_ref=assertion.workflow_ref'
condition="attribute.repository_id == '1275706548' && attribute.repository_owner_id == '184685247' && attribute.ref == 'refs/heads/main' && attribute.workflow_ref == 'Lotargo/lotargo.github.io/.github/workflows/deploy-pages.yml@refs/heads/main'"
if gcloud iam workload-identity-pools providers describe "$provider" --workload-identity-pool="$pool" --project="$project" --location=global --format=json > "$work_dir/provider.json" 2>/dev/null; then
  python3 - "$work_dir/provider.json" "$condition" "$mapping" <<'PY'
import json, sys
provider = json.load(open(sys.argv[1]))
mapping = dict(item.split('=', 1) for item in sys.argv[3].split(','))
assert not provider.get('disabled') and provider.get('state') == 'ACTIVE', 'Existing provider is disabled'
assert provider.get('attributeCondition') == sys.argv[2] and provider.get('attributeMapping') == mapping, 'Existing provider differs from the approved trust'
assert provider.get('oidc', {}).get('issuerUri') == 'https://token.actions.githubusercontent.com', 'Unexpected identity issuer'
PY
else
  gcloud iam workload-identity-pools providers create-oidc "$provider" --workload-identity-pool="$pool" --project="$project" --location=global --display-name='Lotargo Pages main workflow' --issuer-uri='https://token.actions.githubusercontent.com' --attribute-mapping="$mapping" --attribute-condition="$condition" --quiet --format=none
fi

gcloud projects add-iam-policy-binding "$project" --member="serviceAccount:${service_account}" --role="projects/${project}/roles/${role}" --condition=None --quiet --format=none
principal="principalSet://iam.googleapis.com/projects/${project_number}/locations/global/workloadIdentityPools/${pool}/attribute.repository_id/1275706548"
gcloud iam service-accounts add-iam-policy-binding "$service_account" --project="$project" --member="$principal" --role=roles/iam.workloadIdentityUser --quiet --format=none

gcloud projects get-iam-policy "$project" --format=json > "$work_dir/project-policy.json"
gcloud iam service-accounts get-iam-policy "$service_account" --project="$project" --format=json > "$work_dir/account-policy.json"
python3 - "$work_dir/project-policy.json" "$work_dir/account-policy.json" "$service_account" "projects/${project}/roles/${role}" "$principal" <<'PY'
import json, sys
project_policy, account_policy = (json.load(open(p)) for p in sys.argv[1:3])
assert any(b['role'] == sys.argv[4] and 'serviceAccount:' + sys.argv[3] in b.get('members', []) for b in project_policy.get('bindings', [])), 'Read role was not applied'
assert any(b['role'] == 'roles/iam.workloadIdentityUser' and sys.argv[5] in b.get('members', []) for b in account_policy.get('bindings', [])), 'Identity binding was not applied'
print('Verified: read-by-ID role and repository-bound identity delegation.')
PY
printf 'FIREBASE_PAGES_SERVICE_ACCOUNT=%s\n' "$service_account"
printf 'FIREBASE_PAGES_WIF_PROVIDER=projects/%s/locations/global/workloadIdentityPools/%s/providers/%s\n' "$project_number" "$pool" "$provider"
