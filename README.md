**English** · [**French version**](README.fr.md) · [**Download for Windows**](https://github.com/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases/latest/download/Tizecaille.zip) · [What's new](https://github.com/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases/latest)

# Tizécaille · A Dofus 3 multi-account organizer

## Your Cra goes first. Your Eniripsa stays in charge. The right window opens automatically.

You start a fight on your Eniripsa, but your Cra has the highest initiative. **As soon as Dofus signals your Cra’s turn, Tizécaille brings that window to the front.** No Alt+Tab, hotkey or click on the team bar required.

**Tizécaille switches windows. You play every turn.** It sends no clicks or keystrokes to Dofus.

![Floating team bar showing the active character and party leader](docs/preview/0791/bar-en.png)

### Tizécaille learns your turn order as you play

Take a team of four. Even with monsters acting between turns, your characters play in this order.

**Cra → Pandawa → Iop → Eniripsa → Cra**

- **On the first turn notification**, Tizécaille brings the right window forward. You can leave initiative values blank.
- **When the Cra’s turn comes around again**, Tizécaille has seen a full cycle. It saves that order on your PC and remembers it the next time you launch the app.
- **To sort the team bar**, enable automatic sorting in **Team → Combat**. The first character in your list keeps their spot. If that’s your Eniripsa, the bar shows **Eniripsa → Cra → Pandawa → Iop**. The crown marks your leader and the green dot marks the active window.
- **After the fight**, Tizécaille can switch back to your Eniripsa even if the Iop landed the final hit. This optional feature uses local text recognition on the results screen. It’s experimental and off by default.

### Two ways to switch in the same app

| Mode | How to use it |
| --- | --- |
| **Automatic** | Enable turn notifications on each Dofus account and automatic switching in Tizécaille. Keep one of your team’s windows in the foreground. |
| **Manual** | Assign a hotkey to each character, cycle through your team or click a character on the bar. Your shortcuts still work in automatic mode. |

[**Download for Windows**](https://github.com/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases/latest/download/Tizecaille.zip) · Free and open source · English and French · Independent fan project

## Between fights

See your team, daily checklist and timers at a glance. The green dot on the floating bar marks the active window. The crown marks your leader. Drag the egg to move the bar.

![Home dashboard with your team, shortcuts and daily checklist](docs/preview/0791/start-en.png)

## Check who’s ready for the dungeon

Open **Royal Gobball’s Court** in the dungeon gallery. Check the boss’s resistances and review the linked quests. See who still needs to finish a step. In **Quests → Tracking**, click the coordinates to center the map while keeping your guide open.

![Dungeon gallery with boss portraits and game mode filters](docs/preview/0791/hero-en.png)

## Is that belt worth buying?

In **Tools → Compare**, copy A to B and swap one piece. Here, adding the Treadfast belt to the amulet gives **+110 Power** including the set bonus, at the cost of **16 Critical Resistance** at maximum rolls. Select **Changes only** to see what moved.

<details>
<summary>See the side-by-side gear comparison</summary>

![Treadfast gear comparison showing stats and resistances](docs/preview/0791/gear-en.png)

</details>

## Shop once for the whole team

Plan seven days of Almanax offerings for up to eight characters. Add offerings, keys and ingredients to the **Basket**. It combines duplicates and subtracts stock you’ve recorded. You enter prices manually.

_Screenshots from 0.79.1 with sample characters. English item and stat labels use the [DofusDu.de](https://dofusdu.de) catalogue. Game art © Ankama via [DofusDB](https://dofusdb.fr) and [DofusDu.de](https://dofusdu.de). Gear totals exclude smithmagic, requirements and active effects._

## Get started on Windows

1. [Download Tizecaille.zip](https://github.com/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases/latest/download/Tizecaille.zip) and extract everything into a dedicated folder.
2. Run **Tizécaille.exe** with WebView2Loader.dll beside it.
3. Connect your characters, select a leader in **Team** and check your shortcuts in **Settings**.

Choose **English** or **French** at first launch. Change it later in **Settings → Display**. Search for quests in English. The guide uses English objectives and NPC dialogue where available, keeping the French text when a translation is missing.

Already installed? If you use 0.73.0 or earlier, extract this version into a new folder and update your shortcut once. Your profile stays in the same location.

## Play across windows

- **Window layout** — Identify characters by name and colour, and restore their window positions.
- **Quest routes** — Open **Quests → Quest routes** and enter your character’s level. Use 200 for Omega characters. Each route starts at the first unfinished step recorded for that character.
- **Quest prerequisites** — If the guide cannot confirm access, mark the quest as accepted only after you’ve picked it up in the game. You can undo that choice without changing your progress on earlier quests.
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
