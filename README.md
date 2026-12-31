# Habit Tracker

A small Chrome extension that asks "How was today?" once a day. Click a color, and the year fills in like a GitHub contribution graph.

![The year grid with one day open](docs/screenshot.png)

*Sample data.*

## Install

1. Download this repo (**Code → Download ZIP**) and unzip it, or clone it. Keep the folder somewhere permanent, because Chrome loads the extension from it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the folder that contains `manifest.json`.
4. Pin Habit Tracker from the puzzle-piece menu.

## Use

- **Rate your day:** open the popup and click a color. Hover over a color to see its label.
- **Fix or fill in a day:** click its square. The arrows go to the previous or next day.
- **Add habits:** open settings and type a name. Hover over "Day" above the grid to switch between habits.
- **Change colors and labels:** use 2 to 7 day ratings and 2 to 4 habit answers. Removing one you've used keeps it on past days.
- **Reminder:** 9 PM by default, only if you haven't rated the day. Change it under **More**.

## Sync to Google Sheets (optional)

Each change is copied to a tab named `Habit Tracker 2027` (one tab per year) as a colored grid: months down the side, days 1 to 31 across the top. Your day comes first, and each habit gets its own grid below. Click a square to read its label. Your other tabs are never touched.

1. In your Google Sheet, open **Extensions → Apps Script**.
2. In the extension, open **settings → Sync** and click **Copy script**. Paste it over whatever is in the Apps Script editor, then save.
3. Choose **Deploy → New deployment → Web app**. Set **Execute as** to **Me** and **Who has access** to **Anyone**, then click **Deploy**.
4. Approve access. Google warns that the app isn't verified, because it's your own script: choose **Advanced**, then continue.
5. Copy the web app URL, paste it into the extension and click **Connect**.

Good to know:

- Sync goes one way, from the extension to the sheet. Ratings typed into the sheet don't come back, and a synced day you edit there is overwritten.
- "Anyone" means anyone with the URL can reach the script, but it ignores requests without the private key inside it. Don't share the script or commit it.
- Deleting a habit leaves its grid in the sheet.
- If you edit the script, use **Deploy → Manage deployments → Edit → New version** so the URL stays the same.

## Your data

Ratings are stored in your browser, not in this repo. They're only sent to your own Google Sheet, and only if you connect one. **Removing the extension erases them**, so save a backup under **settings → More** first.

## Code

Plain JavaScript with no build step or dependencies.

| File | What it does |
|---|---|
| `popup.js`, `popup.css` | Check-in, grid, side panel and settings |
| `core.js` | Dates, categories, backups; no browser APIs |
| `background.js` | Reminder, badge and sync |
| `sheet-script.js` | The Apps Script that writes to your sheet |

Run the tests with `npm test` (Node 20 or later). After changing the code, click the reload icon for the extension in `chrome://extensions`.

The Geist font is included under the SIL Open Font License (`fonts/OFL.txt`).
