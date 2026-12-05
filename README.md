# Money Plan

A simple, private monthly budget: income vs. expenses, category budgets, a savings goal with suggested cuts, and manual entry or bank CSV upload. Currencies: NIS, US dollar and euro.

One codebase, two ways to use it:

- **Website**: `web/index.html` is the whole app. It's published to GitHub Pages automatically when `web/` changes on `main`.
- **Windows program**: an [Electron](https://www.electronjs.org/) wrapper (`main.js`) around the same page. Push a tag like `v1.4.0` and GitHub builds an installer and a portable `.exe` and attaches them to a Release.

## Where data is kept

Nothing is sent to a server. The website keeps data in the visitor's browser (localStorage) on that device; the desktop program keeps it in `%APPDATA%\Money Plan`. **Settings › Save a backup** downloads a file you can load on another device, browser, or between the website and the program.

## Making a new release

1. Change the app in `web/index.html` and bump the version in the footer and in `package.json`.
2. Push to `main` (the website updates in a minute or two).
3. Tag it: `git tag v1.4.1 && git push --tags` (the Windows build appears under Releases in about 5 minutes).

## Running locally

```
npm install
npm start               # opens the desktop window
npm run dist:win        # builds the Windows .exe files into dist/
```
