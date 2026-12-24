# Unfair Ludo

Ludo, but it doesn't play fair. For 2 to 8 players, in the browser, on your phones.

**Play it:** https://unfairludo.iamdevdiv.com

## Why it exists

A bunch of us had time to kill and a group chat to kill it in. We played Ludo, but normal Ludo is long and not always fun. So I made one where things go wrong on purpose.

My to-be-homies helped: they suggested features, played it, complained, and told me what to fix.

It's vibe coded: the code was written by Claude. The idea came from me, and a lot of the chaos came from them.

## What makes it unfair

- **Cards:** hijack someone's pawn, swap places, freeze a player, steal a card, plant a mine, and more
- **Events:** the table votes on a rule change, or the game picks one for you
- **Wild die:** sometimes you just choose your number
- **Three packs:** Classic, Chaos and Anarchy, depending on how many friendships you want to keep
- Room codes, quick chat and emojis you can throw at each other

## Run it

Needs Node 20 or newer.

```bash
npm install
npm run dev      # game on http://localhost:5173
```

For a real server:

```bash
npm run build
npm start        # everything on http://localhost:2567, change with PORT
```

One optional setting goes in a `.env` file in the project root, see `.env.example`.

## Inside

| Folder | What is in it |
| --- | --- |
| `packages/engine` | the rules, plain TypeScript with no UI or network |
| `packages/server` | rooms and turns, on Colyseus. Games survive a restart |
| `packages/client` | the game screen, in React and Vite |
