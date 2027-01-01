# 0072: Phosphor icons in V3, one file each

Status: accepted, 2027-01-01. Takes up 0029, V2's decision, for the app of V3.

## Context

The app drew its icons itself, twenty-two of them, and more are wanted in place of words on buttons. Drawn one at a time they do not match, and the button for the settings showed sliders, which do not say settings. The operator chose Phosphor, as in V2, with a warning: the index of such a package brings in what it knows of its 1,500 icons, and that may go unnoticed.

## Decision

1. **`@phosphor-icons/core` is where the drawings come from,** as a development dependency with an exact pin. It has no dependencies and no install script. The React package is not used.
2. **One file for each icon.** `import plus from '@phosphor-icons/core/regular/plus.svg?path'` gives the text of its one path, by `scripts/icon-path.ts`, a plugin of the build and of the app's tests. Nothing else of the package is in the app. Its licence goes into `licences.txt` like that of every package of which something is in a build.
3. **The index is refused twice.** The lint refuses it, what it is made of, and the React package. The build, that of the service worker too, stops at anything of Phosphor but a file of `regular/` or `fill/` with `?path`, whether it is imported by the name of the package or by a path into `node_modules`. It also stops at an address in CSS or in `new URL`, which would leave the licence out, and at a file that is not exactly one path. It does not see an address that is put together out of pieces, a style sheet that another brings in with `@import`, or what a worker started with `new Worker` brings in. The app has none of these. Whoever adds one looks at `licences.txt`.
4. **`ui/drawings.ts` names each by what it means in this app,** not by what it shows, so which drawing "close" has is said in one place. An icon is added when something uses it. That file alone may bring in more than ten others.
5. **Regular for all, 21 px in size.** At the 19 px of our own drawings its lines look thin beside the text, and its bold ones too heavy. A filled one is used only where that says something: Stop is a filled square, so that it is not taken for Send, which stands in the same place. The three dots are 27 px, which makes each of them 2.5 px as in our own drawing. The chevron is 18 px, as it stands beside words and would be taller than they are; any smaller, its line is visibly thinner than the others. All take up 19 px only, as nearly all drawings have space around them, so no row or button is larger for it.
6. **A button keeps its word if no icon is plain.** So do those where a wrong guess loses or costs something, and **Steer instead** and **Queue instead**, as no icon says which is which. An icon says nothing to a screen reader; the button it is on has the name. Whoever uses a mouse or the keyboard sees that name beside the button.
7. **A file in a list has the drawing of its kind before its name,** and a folder that of a folder, open for the one you are in. `files/file-kind.ts` is the one table, and goes by the name alone: no file is opened or asked for to draw it. Phosphor has none for some formats, which get the nearest general one: code for JSON, Go and Swift, settings for YAML, TOML and hidden files, the padlock for lock files. What it does not know is a plain file. All have the quiet colour of the text, none a colour of its own. `ui/file-drawings.ts` has the drawings, and is the second file that may bring in more than ten.

   | Where                                                                  | Icon                                                        |
   | ---------------------------------------------------------------------- | ----------------------------------------------------------- |
   | The folder of a session, the shared files, "Sent to you"               | yes                                                         |
   | Changes                                                                | yes, beside what became of the file and its count of lines  |
   | Files put into the message box, and those of a message                 | yes, but a picture that is shown is its own                 |
   | A file from the agent in the chat                                      | yes                                                         |
   | The title over one open file or its changes, and a picture in full     | no: it is one file and not a list                           |
   | What git ignores, when a worktree goes                                 | no: it is a warning, and the names are all there is to read |
   | File names in what the agent writes, and in the tools and the terminal | no: that is text                                            |

## Consequences

- The drawings of files have letters in them and are larger: they and their table are 23 KB, or 6 KB as it is sent. So they come with the app, and no list waits for them. Above 10 KB they would come with the screens that have files.
- An icon costs about 300 bytes in the app, and a new version of the package can change how every one looks. Look at them then, light and dark, on a phone and on a large screen.
- Duotone icons and a few of the filled ones are more than one path and cannot be used.
