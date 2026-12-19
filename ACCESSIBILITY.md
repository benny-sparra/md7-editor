# Accessibility

MD-7 Editor should be usable by anyone who plays an MD-7, whether they work with a mouse, a
keyboard, a screen reader, a translator, or reduced motion. This page describes what the app aims
for, how that is checked, and where it still falls short. It holds the same bar as the FM1 Editor &
Librarian.

## Goal

The app targets [WCAG 2.2](https://www.w3.org/TR/WCAG22/) level AA. It has not been audited by a
third party, so treat that as a goal the checks below enforce, not a certified conformance claim.

## What the app does

- **Keyboard.** Every action is reachable from the keyboard. The kit's pads and the key bed are
  one tab stop moved with the arrow keys, `Home`, and `End`, and `Delete` clears a pad. On the kit,
  the computer keyboard plays the keys as a DAW's musical typing does: `A` to `K` for C4 to C5
  along the home row, with the row above for the black keys; each key says its letter. With an
  MD-7 connected, Sound from chooses where the pads sound: with Computer, the MD-7's own keys
  play the Set too; with MD-7, the pads here sound on the device. Its info tip says how. Samples
  go on a key by dragging a tile from the kit's crate, or without dragging by choosing the key
  and then activating a tile, or with the key's slot select. Upload sample, under the keys,
  opens the file picker for one file, which goes into the Library and the sample list, to be put on
  a key as any sample is; the button says Adding while it works, a toast says it arrived, and a
  failure is an error toast. While the Set has no
  samples, the search box is disabled and described by the message saying why. Fill from tags, on the Pads screen,
  opens a dialog with a layout select, the same tag chips as the Library to choose where samples
  come from, and a list naming the sample each key would get or that it stays as it is; Shuffle
  and In order change the picks, a status line says when they're random, and the footer holds
  only Fill the kit, which says why it can't fill while it can't. A key whose sample has a role
  has Swap for another of that role in its menu, which brings the closest-sounding sample of the
  role first, and the result is a toast. Under the crate rail, once some slot's sample has a tag
  or role, a labelled select, the next tab stop after the rail, narrows the crate to one tag or
  role, with the count of slots for each; the status line above the tiles says how many match.
  Trim
  markers take the arrow keys for fine steps, `Page Up` and `Page Down` for coarse ones, and
  `Shift` for ten times either. Mode switches are one tab stop moved with the arrow keys. Knobs
  are native sliders: the arrow keys, `Page Up`, `Page Down`, `Home` and `End` turn them, and a
  pointer turns them by dragging up or down, with `Shift` for fine steps. Each sample slot's
  actions, and the card's rescan, open and close, sit in a menu behind a ⋮ button: the arrow
  keys, `Home` and `End` move through it, and `Escape` closes it and returns focus to the button.
  The card's backups are in the editor settings.
- **MIDI link.** If the browser already allows MIDI with SysEx, the app connects as it opens, without a
  prompt. Until access is granted, the header's MIDI group, beside the set switcher, holds a
  Connect button (named Connect MIDI), described as asking the browser to let the site control MIDI devices; once
  connected, focus moves to the state that replaces it. If permission is refused it becomes MIDI
  blocked, which opens the editor settings, where the reason is given with a button to try again.
  Once access is granted, the settings also hold the choice of MIDI input. While no MD-7 is
  heard, the header's state is a button that opens them, where numbered steps say how to connect
  it. Windows narrower than
  640px leave the header's group out, and the editor settings hold the Connect MIDI button instead.
- **Sets.** The header names the active set on a button that opens a list of every set: the
  arrow keys, `Home` and `End` move through it, `Enter` or `Space` makes one active, and `Escape`
  or the button again closes it and returns focus to the button. When the active set isn't on a card yet, or has
  changed since it was last applied, the button says so in its accessible description as well as
  in text (windows narrower than 640px keep only the description). The Home screen welcomes you, says what a set is, and lists every set as an item with its sample count, last update, and how many slots and pads it fills (the gauges are a definition list, so each count is read with its name); its radio buttons are one tab stop that picks the active set with the arrow keys. Each item has a menu named for its set, moved with the arrow keys, holding Rename, Duplicate, Export and Delete, and for the active set Apply to card and Versions first. The active set also has an Apply to card button. Dates read as "Just now" or "2 hours ago", with the full time in a tooltip. New set,
  Rename and Duplicate ask for a name in a dialog whose field takes focus, and `Enter` saves.
  Delete asks first, says the set's audio stays in the Library, and focuses the dialog's Close
  button so `Enter` never deletes by accident. Each save keeps a version; Versions opens a dialog
  that lists them as text, each with a Restore button named by its time. The Library says how many sets use each sample, and Remove
  unused samples, in the list's Library actions menu, names every sample it would delete before it
  does. Each Library sample has a tick
  box; the tick boxes are one tab stop moved with the arrow keys, `Home` and `End`, and `Space`
  ticks one. Tick all shown reads as mixed when only some are ticked. While something is ticked, a
  toolbar above the list (one tab stop, moved with the arrow keys, `Home` and `End`) offers Add to
  slots, Export, Tags…, Role and Remove for just those samples, beside an Untick all button. Remove
  asks first, naming the samples and any a set uses. The same tag picker is everywhere: a popover
  from Tags… beside a Library row, the picked sample, the ticked samples and the import tray; a
  dialog from Tags… in a slot's menu or a kit key's menu. Its New tag field takes focus. The field
  filters the tags as you type and adds a new one with `Enter` or the Add tag button; `Down` moves
  to the tick boxes, one per tag and one tab stop moved with the arrow keys, `Home` and `End`,
  mixed when only some of the samples have the tag. What each change did is a status line, and
  `Escape` closes the picker and returns focus to its button. Each Library row's Tags… button is
  named for its sample; only the picked row's is in the tab order (pick a row, then `Tab`), and
  the others show on hover. A slot or key whose file isn't in the Library has Tags… disabled,
  saying why. While the Library has no tags, a line where the tag chips would be says what they
  are for. The picked sample's tags, and a slot's in the Tags tab of its edit area, are chips,
  each with a button named for the tag that takes it off (one tab stop, moved with the arrow keys;
  focus moves to the next tag's button after a removal). That Tags tab has a New tag field above
  the chips, a combobox that suggests the Library's tags the sample lacks and adds one on `Enter`
  or when a suggestion is picked, with a status line for what it did. A long tag is cut short on
  screen but read in full, with the whole name in a tooltip. More like this and Remove for that
  sample are in its actions menu. More like this orders the list's one-shots by how alike they
  sound, the sample itself first, says so in a status line above the list, and Back to name order
  puts the list back; for a loop the item is disabled and says why.
  Tag chips under the search filter the Library, one for each of the 12 most used tags. They are
  one tab stop moved with the arrow keys, `Home` and `End`; on a chip, `Enter` or `Space` (or a
  click) requires its tag and `-` or `Delete` excludes it. Each chip also has its own − button to
  exclude the tag, out of the tab order but always in the accessibility tree, named "Exclude" with
  the tag and marked pressed while the tag is excluded; it shows on hover and focus. Each chip's
  accessible name gives the tag, how many samples it would leave with the other filters, and
  whether it is off, required or excluded. Required chips carry a tick and excluded ones are
  struck through, as well as coloured. A chip that would leave no samples is dimmed with a dashed
  edge, stays focusable, and says so in its description. More tags… opens a popover listing the
  other tags, with a field to filter them, as one tab stop; choosing one requires it and keeps its
  chip in the row. Clear tag filters
  turns them all off. Tags compare without case. Manage tags opens a dialog listing every tag with
  its count as one group of radio buttons (arrow keys, `Home`, `End`); the picked tag can be
  renamed, merged into another by typing its name, or deleted after a confirmation. Tags that
  look alike once case, spaces and punctuation are ignored are offered as merge buttons, and
  nothing merges until one is pressed. Progress and results are a status line in the dialog,
  failures an alert; the dialog closes with its Close button or `Escape`. The import tray says when a file was
  already in the Library and lists the tags each file has, from the Tag every file field, Tag
  these… after the import and, unless
  unticked, the folders it came from, and the role its name suggests, unless that option is
  unticked. Its Copy to the card for the Turntable button has a description that says
  the Turntable plays tracks from the card's top folder and lists 32 items there, or why it can't
  copy; with no card open it is Open card for the Turntable instead. The result is a status line,
  a failure an alert. Beside the search, a select filters the Library by role, each option saying how many
  samples it would leave. A Filters button, marked expanded or not and saying how many are on,
  shows the kind filters (one-shots, loops, fits the patch sampler, mono, stereo,
  edited). They are toggle buttons marked pressed, one tab stop moved with the arrow keys, `Home` and
  `End`, each named with how many samples it would leave. The picked sample's role is a select,
  with a Use button for the role its name suggests while it has none; the ticked samples' toolbar
  has a Role menu, and the list's actions menu gives every sample without a role the one its name
  suggests. While the Library is empty it shows only a line saying so and an Import audio button,
  which opens the Import tab and moves focus to that tab.
- **Sets on a card.** Under the sets, Home lists the sets on the open card with each one's sample
  count and which is active, in words; with no card open it offers Open card. Each other set has a
  Make active button named for it, which asks first in a dialog that starts on Close. Once
  written, focus moves to the status line saying which set is active. The header's list of sets and
  Home's also say "On card" or "Active on card" in text, "On MD-7" or "Active on MD-7" over USB,
  adding "changed" when the two copies differ; the set switcher's button has the same words for the
  active set as its description.
- **Drift.** When the set the card or MD-7 plays differs from the browser's copy, its row says so
  in words, and a line under the list gives the number of differences and which side changed. Its
  buttons are Update set, Save as new set and Revert, or Apply to card when only the browser's copy
  changed. Update set asks first in a dialog that starts on Close, then moves focus to the status
  line. The line appears without being announced.
- **The MD-7's card over USB.** Beside the card folder, Home has a Connect MD-7 over USB button
  (and, with a folder open, the same button in the sets panel; with the MD-7's card open, a
  Disconnect button). Apply to card's first dialog has a Send over USB button beside Choose card;
  focus still starts on Choose card. A missing port, a refused permission, a cable pulled out
  and a sync the MD-7 stopped each show as an alert in words. Over USB the apply dialog says only
  the files that differ are sent, and hides the removal checkbox, saying why. While it sends,
  progress is announced as a status, and a Stop sending button, the dialog's Close button and
  `Escape` each stop it at the next file, leaving the card's old manifest in place. A write to a
  card folder still can't be stopped. The Next, on your MD-7 dialog leaves out ejecting and
  restarting, since the MD-7 reads the card again itself.
- **Applying to a card.** When the card plays a different set, the apply dialog has a ticked Make
  it the active set on the card checkbox, and says which set stays on the card. Apply to card, a button on the active set and an item in its menu, asks for the card if none is
  open, first in a dialog that lists how to get the card into the computer, with focus on Choose
  card. It then compares it with the set in a dialog that lists every file to write with its size,
  the manifest change, the total, a warning if the card changed since the last apply, any
  file the set can't supply, and the checks on the card as it will be. If sounds on the card would
  stop playing, it lists them and offers to import the card as a set instead. The dialog starts on its
  Close button, so `Enter` never writes by accident, and its footer holds only Apply. Remove files
  no longer used is an unticked checkbox listing those files. If the set has samples but no pad
  has one, the dialog says so and offers Put my samples on the pads; focus moves to the line
  saying how many it placed. Once written, a Next, on your MD-7 dialog lists the steps to take on
  the device and stays until closed. On the Import tab, once samples are in slots, Put on pads
  puts them on the empty pads and opens the Pads screen, with focus on its content. While it writes, progress is
  announced as a status and the dialog can't be closed; a failure is an alert that says what the
  card still holds. New set is a split button: its main part makes an empty set, and the arrow
  beside it, More ways to make a set, is a menu button whose menu holds New set from card and New
  set from zip. The menu opens on its first item; the arrow keys, `Home` and `End` move, and `Esc`
  closes it and returns focus to the arrow. An item that can't run stays in the menu, marked
  unavailable, and says why. New set from card first says in a dialog what will happen (the card's
  folder is asked for, its WAVs are copied into the Library, a set named after the card is made
  active, and the card isn't changed); its footer holds only Choose card…, which takes the first
  focus, and Close and `Esc` leave without asking for a card. New set from zip opens the browser's
  file picker for a zip straight away; the file input itself is hidden and out of the tab order.
  While the zip comes in, the item says why it's unavailable, a refused zip is an alert that says
  why, and the new set becomes active. What
  was applied or imported is announced as a status in a toast. Each unused mic take's Add to Library is a
  plain button.
- **Where slots are used.** The info button beside the count of filled slots, and beside the
  count of patches in the Synth screen's User bank, opens a tooltip saying which MD-7 modes use
  the sample slots, on hover, keyboard focus, click or tap. `Escape` closes it, and its text is
  also the button's description.
- **Editing.** A filled slot's name is a button that opens its
  editor in a row beneath it, like Edit… in its menu, and closes it again, as its Close button
  does, asking first about an unsaved audio edit; it says whether the editor is expanded. On the
  Synth screen, the chosen patch is a region over the list, headed by its name, with Play, Edit sound
  and Favourite buttons. The list's patches are list items; each name is a button that shows its
  patch there and keeps focus, marked as the current one, and playing a patch shows it too. Edit
  sound (Edit sample for a user patch, Edit tags for a patch with no settings) says whether the
  editor is expanded beneath it. The same item in a patch's menu opens it and moves focus to that
  button. The editor stays open on the next patch picked; a sample's asks first about an unsaved
  audio edit. A patch's has tabs for its settings (Juno-106 and DX7) and its tags, one tab stop
  moved with the arrow keys, and a close button that hands focus back to the button that opened it. The Tags tab works as a slot's does: a New tag field that suggests the tags already
  on patches, over the patch's tags as chips. A Juno-106 patch's settings can be changed: each
  panel section is a named group. Its sliders are knobs, native sliders, each named by its label
  and giving its value in real units. Each switch is a group of radio buttons named by its label,
  one tab stop moved with the arrow keys, `Home` and `End`. A change is saved as your own version
  of the patch, which the list marks Edited in text; Reset to factory asks first, with the
  dialog's Close button focused, and then returns focus to the settings. A DX7 patch's settings
  are changed and saved the same way. The algorithm is chosen from a group of 32 radio buttons,
  one tab stop moved with the arrow keys, `Home` and `End`, beside a diagram that is an image
  whose name says which operators are heard, which modulate which and where the feedback goes.
  The six operators are tabs, one tab stop moved the same way, showing one operator's named
  groups at a time. A knob that sets a frequency is described by the frequency it gives, each
  envelope graph, whose corners can be dragged, is hidden from assistive technology beside its
  labelled rate and level knobs, which set the same values (a Juno-106 envelope's graph likewise),
  and the groups of
  settings the MD-7 doesn't play are described by a note saying that changing them isn't heard.
  The Sound design window holds the MD-7's sound controls. Over Bluetooth and with older firmware they
  are named groups of knobs and a filter type switch instead, which follow the MD-7 in Free Play and
  may read Not set until they're changed here.
  Each factory patch has a Play button that plays a phrase of about three seconds in the browser;
  it's marked pressed and named Stop while it plays, and its description says the sound is a
  preview from the MD-7's synth engine, not a recording of the instrument. The info button beside
  the patch count shows the same note on hover, focus or press, and Escape closes it. The first
  Play loads the synth, announced as a status, and if it can't play, an alert says why. A patch the synth would
  play as silence is marked Silent in text, and its Play button and the keyboard's keys are
  disabled and described by the reason and what to change.
  The Synth screen's views, MD-7 patches and DX7 libraries, are one tab group moved with
  the arrow keys, `Home` and `End`; the chosen one is underlined as well as coloured. In both lists
  search comes first, above the banks, and covers every bank: starting a search goes back to All,
  and each bank's count becomes its number of matches, so the bank names say where the matches
  are. The shown patch's tags are chips under its name, each with a button named for the tag that
  takes it off, one tab stop moved with the arrow keys as in the Library; Tags… in its menu
  opens the Library's tag picker in a dialog, suggesting the tags already on patches. My patches,
  the last bank, holds the voices copied from the DX7 libraries. Its rows work as a factory patch's
  do, with a dash read as having no patch number, and their menus add Rename…, in a dialog with the
  name selected, and Remove…, which asks first and then moves focus to the list. In DX7 libraries, the collections and their banks run down the side as a tree, one tab stop, each
  named with its count: Up and Down move, Right opens a collection or steps into it, Left
  closes it or steps back out, `Home` and `End` go to the ends, and `Enter` or `Space` chooses.
  Collections start closed and say whether they're expanded. What the libraries are is behind an
  info button before the switches. The voices beside the tree are a table whose count of matches is a status; Show more voices adds 200 rows at a time. The info button and the plays-as-written and
  favourites switches come before it. Each row has a favourite button marked pressed, the
  voice's number in its bank as the row header, its name as a button that folds out its settings
  beneath the row (marked expanded), its bank, its MD-7 fit as text and a menu with Copy to
  My patches, Export voice, Export bank and Send to MD-7. A copy is announced as a status. Export voice and Export bank download `.syx` files; Send to
  MD-7 is disabled with the reason as its description, and so is Export voice, once its bank is
  loaded, for a voice whose values pass the DX7 data sheet. The folded-out voice starts with a
  button, marked expanded, that shows the settings the MD-7 ignores by name, and a Close button
  that folds it away and returns focus to the voice's name; its settings are read only: knobs,
  disabled and described by a note saying so, with each operator a named group in a list, each
  envelope trace beside a sentence of its rates and levels, and the settings the MD-7 doesn't
  play in a disclosure. Loading a bank is a status, and a bank that can't be loaded is an alert. Credits link each collection's source in a new
  tab. Clear slot asks first, with the dialog's Close button focused, so Enter never clears by accident. While
  the editor is open, `Space` plays and stops its audio unless focus is on a control that uses
  `Space` itself. In a slot's Edit audio tab, Select all (or `Ctrl` or `Command` + `A`; `Escape` clears) and the
  two selection edges replace dragging across the waveform: the edges take the same keys as the
  trim markers, and the selection's start, end and length are shown as text. The edit tools are
  one toolbar tab stop moved with the arrow keys, `Home` and `End`; its Effects button opens a
  menu moved with the up and down arrows, and effects that need settings open a dialog on its
  first field, which Close or `Escape` leaves for the Effects button.
  `Ctrl` or `Command` + `Z` undoes (with `Shift`, redoes) anywhere in the editor except a text
  field. The edits made so far are listed as text under History, so the result can be checked
  without the waveform. The playhead line shown while audio plays is decoration.
  In the Library, Edit opens the same editor in a dialog for the picked sample; saving adds the
  result as a new sample and announces its name. Closing the dialog, or pressing `Escape`, with
  edits not saved asks first, with Keep editing focused.
  In the Library, Slice into kit opens a dialog that replaces the waveform's markers: the pieces
  are one radio group moved with the arrow keys, `Home` and `End`, each named by its number, the
  kit key it will go on and its length; `Tab` then reaches the chosen piece's start, a slider with
  the trim markers' keys, whose value is read out in milliseconds and frames. Split piece and Join
  with previous stand in for double-clicking the waveform, and say why when they can't act. The
  number of hits found and where the pieces will go are announced as a status.
- **Screen readers.** Controls have translated accessible names. Firmware-gated controls are
  disabled and say why in their accessible description. Dialogs use the native `<dialog>`
  element and help tips the native popover, so both close with `Esc` and return focus to the
  control that opened them. Progress is announced as a status, and errors as alerts. On Home,
  Samples, Pads and Synth these show as toasts in the bottom corner, so the page never shifts
  under you: errors and warnings stay until dismissed, and results that go by themselves wait while
  the pointer or focus is on them. Inside a dialog, such as the sample editor, they stay in the
  dialog, where they can be reached. Decorative
  discs and the MD-7 wireframe are hidden from assistive technology.
- **Colour and contrast.** Text meets 4.5:1, and the focus ring, the edges of text fields and
  selects, and selected-state markers meet 3:1, against every surface they sit on.
- **Motion.** With reduced motion requested, the platter discs stand still, screens appear
  without sliding in, and the nav and mode-switch indicators snap into place.
- **Language.** Every string comes from the locale files and the page's `lang` attribute follows
  the chosen language. British and American English are available so far.
- **Keyboard.** The Keyboard button in the header, marked pressed while it's open, opens a
  window of 13 keys over any screen, with focus on the keys. It plays the patch last played,
  opened or changed on Synth (the first factory patch until then). A key sounds
  for as long as it's held: with `Space` or `Enter`, or with a pointer, even one that slides off
  it. A screen reader's activate plays a short note. The computer keyboard plays the keys too,
  `A` to `K` along the home row with the row above for the black keys, and `Z` and `X` move down
  and up an octave; each key and octave button shows its letter. These single-letter shortcuts
  work only while focus is inside the window, and not with `Ctrl`, `Command` or `Alt`. While an
  MD-7 is connected, Play on is a group of two radio buttons, Browser (the default) and MD-7, one
  tab stop moved with the arrow keys, `Home` and `End`. On one of your own patches, which the MD-7
  doesn't have, the keys are disabled and described by the reason. The keys are a toolbar with one tab stop
  moved with the arrow keys, `Home` and `End`, each named by its note; a held key shows a dot as
  well as its octave's colour. On a patch that would be silent the keys are disabled and described
  by the reason. Two buttons move the keys down or up an octave and announce the new range; at
  either end the button stays focusable and says why it does nothing. `Escape` or the close button
  shuts the window and returns focus to the header button.
- **Floating windows.** The keyboard, Sound design, the virtual MD-7 and the MD-7 Screen drag by their title
  bars with a pointer, or move with the arrow keys from the Move button, the grille at the start
  of the title bar. In these windows and in dialogs, the title bar and any footer stay in place
  while the content between them scrolls.
- **Sound and settings.** With an MD-7 on a USB cable the Sound design window and the
  Settings screen show its own values, and
  change and follow them. Every control is a native slider or select with a visible label; knobs
  also give their value in real units. Until the values are read, and on firmware that can't share
  them, the controls are disabled and described by the message saying why, and Try again reads
  again. Settings the firmware doesn't offer yet stay disabled under their own heading, described
  by what they wait for. A change the MD-7 refuses puts the old value back and says why in a
  status message; a lost connection is an alert. Changes made on the MD-7 update the controls
  without an announcement, so turning a disc doesn't talk over you. Pitch bend has no spring:
  Centre bend returns it, and so does closing the window. Turning USB audio on asks first, with the
  dialog's close button focused.
- **Sound design.** A button at the end of the screen nav, beside MD-7 Screen, opens the window over
  any screen and moves focus into it; it stays open as the screen changes. `Escape`, the close
  button or the same button shuts it, and focus returns to the button. With no MD-7 connected it
  says so and offers to connect. Labels cut short to fit, such as LP24 and Arp tempo, keep their
  whole names for assistive technology, and show them on hover. On a narrow screen the button shows only its icon and keeps its
  name, and the window takes the width of the screen.
- **MD-7 Screen.** A button at the end of the screen nav opens a window that shows an MD-7 screen,
  with or without a device. On a narrow screen the button shows only its icon and keeps its name.
  On the home screen the MD-7 drawing is a button that opens it too, named by the line of text on
  it. With an MD-7 on USB the picture is the device's own screen, live; otherwise it is an example,
  and a line of text above it says which. The picture is named by the mode and page and described
  by the words on it. While it is live, a change of mode, page or highlighted row is announced
  politely; other changes, such as a value moving, are not, so turning a disc doesn't talk over the
  user.
- **Modes in the MD-7 Screen.** They are vertical tabs: one tab stop, where the up and down arrows,
  `Home` and `End` move, and Enter or Space chooses. Choosing also switches a connected MD-7, which
  the list's description says, so moving along it alone changes nothing. The list follows the MD-7
  when its mode changes. On firmware that can't be switched from the editor, choosing shows an
  example instead, says why, and offers Back to live.
- **Help in the MD-7 Screen.** The Show help switch, remembered in this browser, puts numbered
  markers over the picture, and buttons below it for the notes that have nothing to mark. They are
  one toolbar and one tab stop, moved with the left and right arrows, `Home` and `End`. Each is
  named by its note and described by the note's whole text: what the thing shows, its range, and
  which control changes it. Hovering, focusing or pressing one shows that note, which stays until
  another is picked, and picks its control out on a drawing of the MD-7; the drawing is hidden from
  assistive technology, as the note names the control in text.

## Known barriers

- **The MD-7 itself.** The app cannot make the instrument's own screen, keys or sound more
  accessible.
- **Browser support.** The card editor needs the File System Access directory picker and the
  device link needs Web MIDI, which only Chromium browsers have.
- **One dark theme.** There is no light theme, and the app does not yet adapt to forced colours
  (such as Windows High Contrast).

If something else gets in your way, please report it.

## How it is checked

Every change runs `npm run check`, which includes:

- Oxlint's JSX accessibility rules for roles, names, labels, and keyboard patterns.
- [axe-core](https://github.com/dequelabs/axe-core) against representative rendered states:
  every screen with a card open, a broken card's issues, no card, the Home screen with its
  versions, name and new-set-from-card dialogs, the open set switcher, the card panel's import offer, the apply
  dialog, the slot editor's Edit audio
  tab with its Effects menu and an effect dialog, a Library sample's editor and its discard
  question, the loop slicer, the Library's role and kind filters with the Role menu open, the
  Fill from tags dialog, the tag picker from a Library row and from a kit key's menu, the
  clear-slot question, the editor settings, the MIDI log, the virtual
  MD-7, the Sound design window offering to connect, that window and the Settings screen reading an MD-7 and after it keeps a value, the USB audio
  question, the Learn the MD-7 guide, a DX7
  patch's settings, an edited Juno-106 and DX7 patch and their reset questions, the
  floating keyboard idle, with a key held and on a silent patch, and a patch preview loading,
  playing and failing
  (`npm run test:a11y`).
- A contrast test (`src/test/colour-contrast.test.ts`) that resolves every text and non-text
  colour pairing from the theme tokens in `src/index.css`. jsdom has no layout, so axe cannot
  judge colour.
- A reduced-motion test (`src/test/reduced-motion.test.ts`) that every animation is gated by
  `motion-safe:` and every moving transition snaps under `motion-reduce:`.
- Rendered tests that controls carry their accessible names, keyboard routes, and gated-control
  descriptions.

Playwright journeys cover layout-dependent behaviour. Screen readers and focus visibility are not
tested automatically.

## Reporting a barrier

Open an [accessibility barrier](https://github.com/benny-sparra/md7-editor/issues/new?template=accessibility-barrier.yml)
issue describing what you were trying to do, what happened instead, and your browser, operating
system, and any assistive technology you use. Accessibility barriers are treated as bugs, and a
barrier that stops someone completing a task is fixed before new features.

## Contributing

New UI follows the accessibility rules in [`AGENTS.md`](AGENTS.md#accessibility): semantic HTML,
native dialogs and popovers, accessible names from the locale files, keyboard support for every
interaction, and the reduced-motion snap for every animation, with a rendered test for each. A
change that puts a colour on a new surface adds the pairing to the contrast test.

## Ownership

The project maintainer, [Ben Sparrow](https://github.com/benny-sparra), is responsible for this
statement and reviews it whenever a feature changes how the app is used. Last reviewed December 2026.
