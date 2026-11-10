# Pokémon Binder Planner

A web app for planning trading-card binders page by page: pick which cards go in which slot, rearrange them with drag and drop, and keep several binders saved in your browser.

**Live demo:** https://xavierblas-dev.github.io/pokemon-binder-planner/

## Features

- **Binder pages with drag and drop:** place cards in slots and move them between pages in edit mode.
- **Search and filters:** find cards by name, set and rarity.
- **Several binders:** each binder is saved separately.
- **Book view:** flip through the binder like a real one.
- **Card prices:** reference market prices shown per card.
- **Light and dark theme:** follows your system preference, and you can switch it yourself.
- **Responsive layout** for desktop and mobile, with ARIA labels for keyboard and screen-reader users.

## Tech

- Plain **HTML, CSS and JavaScript** (ES6+), no framework and no build step.
- Data from public REST APIs: [PokéAPI](https://pokeapi.co/) and [TCGdex](https://tcgdex.dev/), fetched with the Fetch API and cached locally.
- State kept in **localStorage**, so nothing is sent to a server.
- Hosted with **GitHub Pages**.

## Run it locally

Clone the repo and open `index.html` in a browser, or serve the folder with any static server, for example:

```
npx serve .
```

## About this project

I designed and built this project with AI-assisted development (Claude Code): I decided what the app should do, how it should look and behave, and reviewed and tested each feature.

This is a personal fan project, not affiliated with or endorsed by Nintendo, The Pokémon Company or Game Freak. Card images and data come from the public APIs listed above.

---
Made by **Xavier Blas** · [GitHub](https://github.com/xavierblas-dev)
