# Hide the Ads. Keep the Page Working

I opened a new browser. The ads were already there. To get rid of them, I'd have to go to the extension store and reinstall my usual AdBlock. I couldn't be bothered. Then I got curious about whether I could write my own. I wanted something better and faster on the sites I use, something of my own that wouldn't ask me for money or send usage statistics. That's how I saved myself a couple of clicks and took on an entire extension.

![A hand gives the middle finger to the red AdBlock icon with its white stop hand](assets/cover.jpg)

AdBlock can open a page asking you to pay after you install it. Its privacy policy describes usage statistics, including counts of blocked requests and ads. A payment tab from an ad blocker still strikes me as a good joke. For mine, I wanted a counter that shows what was hidden on the page I have open. [Installing AdBlock](https://helpcenter.getadblock.com/adblock-help-center/install-adblock) · [AdBlock privacy policy](https://getadblock.com/en/privacy/)

The first interesting problem showed up in a news feed. There, an ad looks like the neighboring story, with a picture and a headline. You notice “Sponsored content” after you've already started reading. That card can arrive in the same data as the news. Block the whole request and one ad turns into a completely empty feed.

## One request can bring the whole feed

Network rules are useful when the browser requests an advertising resource separately. AdLens ships Chrome rules based on the AdGuard Base and Russian lists. Chrome applies them through `declarativeNetRequest`. If a request matches a blocking rule, Chrome can stop it before the resource loads. [Chrome documentation](https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest) · [AdLens filter sources](https://github.com/Lotargo/adlens/blob/v0.1.5/extension/rules/sources.json)

Once the site has placed a card between the news stories, we have to look at the page itself. What does the little disclosure say? Where does the link go? How is the container marked up? AdLens hides a regular feed card when a short disclosure appears alongside a paid link or signs of an ad container. Clearly marked ad slots have their own rule. An article about advertising can have the word “advertising” right in its headline. That alone settles nothing. [Card detector](https://github.com/Lotargo/adlens/blob/v0.1.5/extension/detector.js)

Feeds have another habit. As you scroll, they can reuse the same page element for a different card. In the browser test, I put an ad in a card and then change the label and link in that same spot to an ordinary story. AdLens needs to hide it first and show it again afterward. Otherwise, a few scrolls later, the blocker starts hiding stories for something a previous tenant did. [AdLens browser test](https://github.com/Lotargo/adlens/blob/v0.1.5/tests/browser.test.mjs)

## A nod to RUTUBE

Credit where it's due to RUTUBE and other players built for Russian audiences. Your usual blocker can clear everything around the video, and the first thing you see when you press Play is still an ad. RUTUBE can run ads before or during a video, even when its player is embedded on somebody else's site. [RUTUBE player documentation](https://rutube.ru/info/embed/)

I closed some of those gaps in AdLens. Network rules catch known ad requests. In embedded Kodik and Aniboom players, AdLens also looks inside the frame. It can hide a marked ad slot while leaving the video and its controls in place. [Extension manifest](https://github.com/Lotargo/adlens/blob/v0.1.5/extension/manifest.json)

## How I use AdLens on a page

I wanted to know why the extension had hidden something in the first place. The panel shows counts for the open page and the reasons blocks were hidden. If a card slips through, I can select it with the mouse and save a rule for that site. If I hid the wrong thing, I can remove the rule or pause filtering for the site. Chrome keeps the settings locally. [AdLens overview](https://github.com/Lotargo/adlens/blob/v0.1.5/README.md)

AdLens v0.1.5 is available as an unpacked extension for Chrome 128 or later. The source and installation instructions are on GitHub. [AdLens release](https://github.com/Lotargo/adlens/releases/tag/v0.1.5) · [Repository](https://github.com/Lotargo/adlens)
