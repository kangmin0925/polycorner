# itch.io page

## Title

PolyCorner

## Short description

A two-player board game with the same pieces for both sides. Yours may only meet at the corners.

## Description

Both players get the same pieces in the same order, so nobody wins on a lucky draw. You take turns placing them on a 15 by 15 board. Each new piece has to touch one of your own at a corner, and your own pieces may never share a side.

Every cell you cover is worth 1 point. Yellow cells give 3 or 5 extra. When neither side can place anything, the higher score wins.

There is a short practice game, then ten bots that each play differently. To play a friend, open Play online, create an invite and send them the code. Quick match looks for another player while you play a bot.

**Mouse and keyboard**

- Move the mouse to aim, left click to place
- Mouse wheel or 1, 2, 3: switch piece
- Z: rotate, X: flip
- Arrow keys and Enter: play without a mouse

**Touch**

- Drag on the board to aim, then press Place
- Tap a piece below the board to switch

Your progress is saved in this browser. The game is in English and Korean.

Made with AI help: the code, art and text were made with Claude.

This is an early version. If a rule was unclear or a bot felt unfair, tell me in the comments.

## Settings

| Field | Value |
|---|---|
| Kind of project | HTML |
| Release status | In development |
| Pricing | No payments (or donations) |
| Upload | `dist/itch/index.html`, marked as played in the browser |
| Embed | Embed in page, 960 x 580 |
| Fullscreen button | Off (it would cover part of the game) |
| Mobile friendly | On |
| Scrollbars | Off |
| Genre | Puzzle or Strategy |
| Tags | board-game, two-player, turn-based, minimalist, abstract |
| Multiplayer | Online, 2 players (set in Metadata; no multiplayer tag needed) |
| Languages | English, Korean |
| AI disclosure | Yes. Tick every kind that applies: code, graphics, text, and sound (the effects are made by the code) |
| Cover | `store/cover-itch-1260x1000.png` |
| Screenshots | `store/itch-1-basic.png`, `store/itch-2-dark.png`, `store/itch-3-brick.png` |

## Before making the page public

The game server only accepts pages it knows. In Railway, set `ORIGINS` to:

    *.crazygames.com,https://html-classic.itch.zone,https://html.itch.zone

Saving this restarts the server and ends running matches. Bots work without it.
