---
name: ad-creative
description: "Turn a brief into Meta-ready ad creatives with generate_image: three hook angles, one image per placement (1:1 feed, 9:16 Stories and Reels, 16:9 cropped to 1200x628 for link ads), copy within Meta's limits, and a matching pre-lander for every ad. Use when the person asks for ads, ad creatives or paid social."
---

# Ad creatives

Make ads that are ready to upload. A video ad belongs to Video Studio; this guide is for image ads.

## 1. Brief

Collect, in one short message, only what is missing: the product and its one main benefit, the audience, the offer, the
landing URL, the brand look (colours, fonts, logo, photos the person has) and the placements. Read the landing page or the
files the person gave before asking. Assume Facebook and Instagram feed, Stories and Reels when no placement is named.

## 2. Three hook angles

Write three different angles before any image, each one line with the emotion it plays on, for example:

- **Pain**: the problem the audience lives with today.
- **Outcome**: the result they get, shown, not claimed.
- **Proof**: a real number, review or name the person gave you. Never invent one.

Show the three and carry on with all of them unless the person picks one.

## 3. Images, one per placement

For each angle call `generate_image` once per placement, with the same scene, product and style each time:

| Placement | `aspect` | Deliver |
| --- | --- | --- |
| Feed (Facebook, Instagram) | `1:1` | 1080x1080 |
| Stories and Reels | `9:16` | 1080x1920; keep text and faces out of the top 14% and bottom 20%, where the app draws its own buttons |
| Link ad (right column, Audience Network) | `16:9` | crop the centre to 1200x628 (1.91:1); keep the subject inside that crop |

Put the on-image headline in the prompt, in quotes, at most 6 words, large and high-contrast. Keep other text off the image.
Pass the person's logo or product photo as a reference when you have one. Look at every image before you show it: spelling,
hands, faces, product shape. Make it again if anything is wrong.

## 4. Copy within Meta's limits

For each ad write:

- **Primary text**: the first 125 characters must carry the hook and the offer; Meta cuts the rest behind "See more".
- **Headline**: at most 40 characters.
- **Description**: at most 30 characters.
- **Call to action**: one of Meta's buttons (Learn More, Shop Now, Sign Up, Get Offer, Book Now).

Count the characters; give the count next to each line.

## 5. Compliance

Meta rejects ads that break its advertising standards. Never make:

- before-and-after images or claims, or a body or face "fixed" by the product;
- copy that asserts or implies a personal attribute of the reader: health, weight, money trouble, race, religion, age, sexual
  orientation, criminal record ("Are you overweight?", "Other single parents like you");
- fake buttons, play icons, notifications, cursors or system dialogs on the image;
- unproven claims ("guaranteed", "#1", "cure"), shocking images or a hidden price.

Say which rule changed a request the person made.

## 6. A pre-lander for every ad

Each ad gets its own pre-lander: a short page between the ad and the person's landing URL. It repeats the ad's
headline word for word, uses the same image and the same colours, fonts and tone, so the click feels like the same story.
Then:

- one short section on the angle's pain, outcome or proof;
- the offer and one button to the landing URL, with the ad's UTM tags kept;
- nothing the ad did not promise.

Build it with `show_html` so the person sees it next to its ad; publish it with `publish_page` only when the person asks.

## 7. Hand-off

Show every ad as a set: the angle, its images per placement, its copy with character counts and its pre-lander. Name the
files `<angle>-<placement>.png` (for example `pain-feed.png`, `pain-stories.png`, `pain-link.png`) in the working folder.
