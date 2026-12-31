**English** · [**Lire en français**](README.fr.md) · [**Download for Windows**](https://github.com/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases/latest/download/Tizecaille.zip) · [What's new](https://github.com/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases/latest)

# Tizécaille · Automatic turn switching for Dofus 3

**Your turn? Your character’s window comes to the front.** Enable turn switching in Tizécaille and window flashing in Dofus on each account. When Windows signals a turn, Tizécaille brings the matching game window forward.

**Zero clicks or keystrokes sent to Dofus.** You choose every spell, move and action. For quick manual switches, use the floating team bar or your own shortcuts.

Between fights, pick up each character’s quests where you left off, check dungeon requirements and compare gear before spending your kamas.

**Free · Windows · English / French interface · Independent fan project**

![Home dashboard with your team, shortcuts and daily checklist](docs/preview/078/start-en.png)

## Keep the team in view

![Four characters on the floating bar with a leader and an active window](docs/preview/078/bar-en.png)

Optional return to leader uses local text recognition on the combat results screen. It is experimental and off by default.

The green dot marks the active window. The crown marks your leader. Click a character or use a shortcut to switch windows. Everyone keeps their spot on the bar even when turn order changes. Drag the egg to move the bar.

## Check the party before you enter

Search for **Bouftou Royal** using the French dungeon name, check the boss’s resistances and open the linked quests. See who still needs to finish a step. In **Quests → Tracking**, click the coordinates to center the map while keeping your guide open.

![Dungeon gallery with boss portraits and game mode filters](docs/preview/078/hero-en.png)

## Is that belt worth buying?

In **Tools → Compare**, copy A to B and swap one piece. Here, adding the Treadfast belt to the amulet gives **+110 Power** including the set bonus, at the cost of **16 Critical Resistance** at maximum rolls. Select **Changes only** to see what moved.

<details>
<summary>See the side-by-side gear comparison</summary>

![Treadfast gear comparison showing stats and resistances](docs/preview/078/gear-en.png)

</details>

## Shop once for the whole team

Plan seven days of Almanax offerings for up to eight characters. Add offerings, keys and ingredients to the **Basket**. It combines duplicates and subtracts stock you’ve recorded. You enter prices manually.

_Screenshots from 0.79.0 with sample characters. English item and stat labels use the [DofusDu.de](https://dofusdu.de) catalogue. Game art © Ankama via [DofusDB](https://dofusdb.fr) and [DofusDu.de](https://dofusdu.de). Gear totals exclude smithmagic, requirements and active effects._

## Get started on Windows

1. [Download Tizecaille.zip](https://github.com/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases/latest/download/Tizecaille.zip) and extract everything into a dedicated folder.
2. Run **Tizécaille.exe** with WebView2Loader.dll beside it.
3. Connect your characters, select a leader in **Team** and check your shortcuts in **Settings**.

Choose **English** or **Français** at first launch. Change it later in **Settings → Display**. Some labels and game data remain in French.

Already installed? If you use 0.73.0 or earlier, extract this version into a new folder and update your shortcut once. Your profile stays in the same location.

## Play across windows

- **Team bar** — Jump to the next or previous character, or assign a shortcut to each window. The bar learns turn order from Windows taskbar notifications.
- **Window layout** — Identify characters by name and colour, and restore their window positions.
- **Quest routes** — Open **Quêtes → Parcours de quêtes** and enter your character’s level. Use 200 for Omega characters. Each route starts at the first unfinished step recorded for that character.
- **Uncertain requirements** — Check **Accès à vérifier** for quests that need confirmation. If you already accepted one in game, choose **Déjà acceptée en jeu**. You can undo this without changing prerequisite progress.
- **Tools** — Look up the daily Almanax, follow treasure hunt clues, track Archmonsters and compare run times in the levelling log. Timers keep running while their windows are hidden.

## What Tizécaille can see

Tizécaille brings windows to the foreground. It does not read game memory, inspect game traffic or send clicks or keystrokes to the game. You paste and confirm copied `/travel` commands yourself. The optional return-to-leader feature uses local recognition of the combat results screen. Quest routes rely on progress you record, without reading your inventory or quest log.

The Almanax and treasure hunts use [DofusDu.de](https://api.dofusdu.de) and [DofusDB](https://dofusdb.fr). Team sharing uses [ntfy.sh](https://ntfy.sh) for presence, progress, meeting points and messages. Online narration sends step text to Microsoft. Windows voices work offline.

## Build and contribute

Tizécaille uses Tauri 2, Rust and an embedded HTML/JavaScript interface. On Windows, install Rust, Visual Studio C++ Build Tools and the Tauri CLI, then run the following from the repository root.

```sh
cargo install tauri-cli --version "^2"
cd src-tauri
cargo tauri build
```

See the [Linux cross-build instructions](README.fr.md#depuis-linux-cross-compilation) and [technical guide](LISEZ-MOI.md) in French. Issues and pull requests are welcome. Check new coordinates against two sources and write guide text in your own words.

Tizécaille is an unofficial fan project, independent of Ankama. Dofus is a trademark of Ankama Games. [MIT licence](LICENSE)
