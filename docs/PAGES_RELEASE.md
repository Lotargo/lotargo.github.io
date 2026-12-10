
# Pages release and rollback

Local builds and pull-request checks assemble the public tree without
publishing it. The Pages workflow runs on main and builds the selected
published sources into .pages-source before adding the first-paint snapshot.

## Before the switch

Confirm that .article-import contains only its README in the publication
branch and that Import article bundles has no queued or active runs.
Verify the current public pages and Telegram publication state. Keep the
site/pre-m4 tag on the checked revision with automatic Telegram sending
disabled. The publication switch is a separate commit.

## Check a release

Use lotargo deploy status --commit SHA to look up that revision. The import
receipt records the originally queued commit and the installation commit.
The Pages report records the commit actually assembled, run ID and outcome.
A release without a matching report has unknown Pages status.
Use the deployed SHA with `--commit` when previewing or requesting Telegram
delivery for an installed article.

Ordinary pushes can deploy Pages. Telegram delivery uses the exact approved
request and checks the bot and channel with getMe and getChat. The workflow
records a reservation in Git before it calls a message-changing API.
A rerun skips a confirmed message. If the result is delivery_unknown, verify
the actual message and reconcile the reservation before any new attempt.

A successful article delivery updates content/site/telegram-publications.json.
The next Pages run refreshes message links. A Telegram failure leaves the
deployed site available.

## Restore an earlier release

Use lotargo restore article:SLUG --source REV to inspect a particular revision.
Use --apply to restore the files in the working copy, then validate, stage and
commit the result.

To return to the installed-tree Pages workflow, revert the publication
switch commit with lotargo revert SHA. Keep the earlier commit that disabled
automatic Telegram sending. Review changes under content since site/pre-m4
and compare the rebuilt routes before publishing the revert. Modern article
updates remain in Git and should be reconciled with the installed tree if
they also belong in the rollback release. The fallback Pages builder carries
forward the current public Telegram message links.
