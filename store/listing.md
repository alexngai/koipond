# Chrome Web Store listing: Koi Pond Simulator 1.1.0

Everything the Developer Dashboard asks for, ready to paste. The package is
`release/koi-pond-simulator-<version>.zip` (`npm run zip`); the images are in this folder
(`npm run store` renders them again).

## Updating the listing

Open the item in the [Developer Dashboard](https://chrome.google.com/webstore/devconsole),
**Package → Upload new package**, pick `release/koi-pond-simulator-1.1.0.zip`, update the tabs
below, and **Submit for review**.

## Store listing tab

**Name** (from the manifest): Koi Pond Simulator

**Summary** (from the manifest, 132 characters at most):
Living water scenes on every new tab: koi pond, stream, river, reef, kelp forest, open ocean, or beach, day or night.

**Description**:

```
Open a new tab onto water. Koi Pond Simulator turns Chrome's new tab page into a living, procedurally generated water scene to glance at between tasks.

Seven curated scenes, each laid out fresh on every tab or with a click of the reroll button:

• Koi pond: procedurally patterned koi in a dozen classic varieties (kohaku, sanke, showa, ogon and more) gliding beneath water lilies as light rain rings the surface.
• Woodland stream: a mossy forest ravine with braided channels, curved cascades, fallen mossy logs, overhanging vine-maple boughs, floating maple leaves, and salmon navigating around boulders.
• Mountain river: a broad pebble riverbed with salmon holding in the current behind smooth boulders as foam and maple leaves drift downstream.
• Coral reef: structured reef ecosystems with shelf coral, staghorn, brain coral, and seagrass, inhabited by schooling reef fish, resident damselfish, sea turtles, rays, and patrolling reef sharks.
• Kelp forest: tall swaying golden kelp canopies anchored on rocky ledges with garibaldi, leopard sharks, and coastal fish weaving through the fronds.
• Open ocean (Pelagic): deep-blue sunlit swells where striped marlin herd schools of fish into swirling bait balls, alongside mobula rays and gliding whale sharks.
• Beach: translucent surf washing smoothly over wet sand and coastal granite crags with patrolling shallow-water fish.

Every scene has a day and a night palette. Let it follow your clock (with day and night times you can set), or pick one. Fish react to and swim away from your cursor.

An optional clock and search box (it searches with your default search engine). Your settings sync between your computers through your Chrome account.

No accounts, no ads, no tracking: the extension collects no data and makes no network requests of its own.

New in 1.1: expanded from 3 to 7 scenes — adding Woodland Stream, Kelp Forest, Open Ocean (Pelagic), Mountain River, and Beach — plus richer structured coral reefs, new marine wildlife, and a quick layout reroll button.
```

**Category**: Fun (or Art & Design, whichever the dashboard offers)

**Language**: English

**Graphic assets**:

- Store icon: from the package (`public/icons/icon128.png`)
- Screenshots (1280x800, pick up to 5 for the dashboard): `screenshots/1-pond-day.png`, `screenshots/2-stream-day.png`, `screenshots/3-reef-day.png`, `screenshots/4-kelp-day.png`, `screenshots/5-pelagic-day.png`, `screenshots/6-beach-day.png` (extra)
- Small promo tile (440x280): `promo-440x280.png`

## Privacy practices tab

**Single purpose**:

```
Replaces the new tab page with an animated water scene (koi pond, woodland stream, mountain river, coral reef, kelp forest, open ocean, or beach), with an optional clock and search box.
```

**Permission justification**:

- `storage`:
  ```
  Saves the user's settings (scene, time of day, and whether the clock and search box show) with chrome.storage.sync, so they persist and follow the user between their computers.
  ```
- `search`:
  ```
  The optional search box on the new tab page sends the user's query to their default search engine through chrome.search.query, rather than to a fixed provider.
  ```

**Remote code**: No, I am not using remote code. (Everything is bundled in the package.)

**Data usage**: tick none of the data types (it collects none), then tick all three certifications
(not sold to third parties, not used for unrelated purposes, not used for creditworthiness).

**Privacy policy URL**: if the dashboard asks for one, link to `store/privacy-policy.md` on GitHub.
