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
  MD-7 connected, its own keys play the Set here too. The
  chosen pad's sample is named over the pads, with its tags, a favourite toggle and buttons to
  step through the pads; Edit opens its editor in a dialog, or on an empty pad is disabled and
  described by how to fill it. The computer keyboard still
  chooses and plays the pads from the dialog, and leaving a pad with an unsaved audio edit asks first. Samples
  go on a key by dragging a tile from the sample list, or without dragging by choosing the key
  and then activating a tile. Undo and Redo, two buttons over the list on Pads and Samples, take
  back and remake changes to the set; each is described by the change it would make, or by why
  there's none, and stays focusable then. `Ctrl` or `Command` + `Z` does the same (with `Shift`, or
  `Ctrl` + `Y`, redoes) except in a text field, a menu or another dialog. A status says what was
  undone or redone. A slot's Trim and tune tab has its own pair, for that slot's trim and tuning
  only. A whole drag, or a run of key presses on one control, is one step. Import…, over the list, opens the Import dialog the Samples screen
  uses too, and audio dragged onto the screen opens it as well. On Pads its steps say new samples
  go straight into free slots, and they do once each batch finishes, skipping any the Set already
  has; a toast in the dialog says how many went in. The list then shows every sample, unfiltered. While the Set has no
  samples, the search box is disabled and described by the message saying why. A key whose sample has a role
  has Swap for another of that role in its menu, which brings the closest-sounding sample of the
  role first, and the result is a toast. Beside the All and Unused tabs, once some slot's sample has a
  tag or role, a labelled select, the next tab stop after the tabs, narrows the list to one tag or
  role, with the count of slots for each, and a Favourites only switch narrows it to starred
  samples; the status line above the tiles says how many match.
  Trim
  markers take the arrow keys for fine steps, `Page Up` and `Page Down` for coarse ones, and
  `Shift` for ten times either. Mode switches are one tab stop moved with the arrow keys. Knobs
  are native sliders: the arrow keys, `Page Up`, `Page Down`, `Home` and `End` turn them, and a
  pointer turns them by dragging up or down, with `Shift` for fine steps. Each sample slot's
  actions, and the card's rescan, open and close, sit in a menu behind a ⋮ button: the arrow
  keys, `Home` and `End` move through it, and `Escape` closes it and returns focus to the button.
  The card's backups are in the editor settings, as is the switch that stops visits being counted.
  The settings' Local storage section has Back up and Restore backup, for everything the browser keeps.
  Either closes the settings and returns focus to their button; progress and results are toasts, and
  while one runs both buttons are disabled and say why. Restore backup opens the file picker, then a dialog
  that says what the backup holds and focuses its Close button, so `Enter` never restores by
  accident. It can't be closed while it restores, then the page reloads and a toast says it's done.
- **MIDI link.** If the browser already allows MIDI with SysEx, the app connects as it opens, without a
  prompt. Until access is granted, the MIDI connection region at the end of the screen nav holds a
  Connect MIDI button, described as asking the browser to let the site control MIDI devices; once
  connected, focus moves to the state that replaces it. If permission is refused it becomes MIDI
  blocked, which opens the editor settings, where the reason is given with a button to try again.
  Once access is granted, the settings also hold the choice of MIDI input. While no MD-7 is
  heard, the region's state is a button that opens them, where numbered steps say how to connect
  it. Windows narrower than
  768px leave the region out, and the editor settings hold the Connect MIDI button instead.
- **Offline use and new versions.** After the first visit the editor opens with no connection, and
  Chrome and Edge offer to install it as an app. The settings' Offline use section says in words
  whether it is ready. When a new version is ready, a toast says so as a status, without taking
  focus, and stays until it is dismissed. Its Load new version button saves the set, then reloads the
  page; the settings hold the same button, and nothing reloads by itself. If the editor was updated in
  another tab and this one can no longer save, a dialog says so and starts on its Close button. Once
  closed, the message stays as an alert with a Reload button.
- **Sets.** The header names the active set on a button that opens a list of every set: the
  arrow keys, `Home` and `End` move through it, `Enter` or `Space` makes one active, and `Escape`
  or the button again closes it and returns focus to the button. When the active set isn't on a card yet, or has
  changed since it was last applied, the button says so in its accessible description as well as
  in text (windows narrower than 640px keep only the description). The Home screen welcomes you beside a drawing of the MD-7 whose pads play the active set: click them, use the same computer keys as Pads, or tab to them as one toolbar moved with the arrow keys, `Home` and `End`, where `Enter` or `Space` plays the pad and the drawing outlines the one with focus. Each is named for its note and sample, and the drawing itself is hidden from assistive technology. The first time Home opens after the page loads, the drawing comes together piece by piece, once and in under three seconds; the page's text and controls are there from the start, and playing a pad, tabbing to one, dragging the drawing or pausing it finishes it at once. The drawing sways slowly and has a button to pause it; with reduced motion it is in place from the start and holds still, and a struck pad only lights. The first pad played by mouse or keyboard brings up the letter of the computer key on each pad that has a sample; every pad's button gives its letter to assistive technology from the start. Dragging the drawing turns it for a different look, which does nothing else, so there is no keyboard equivalent. Home then lists every set as an item with its sample count, last update, and how many slots and pads it fills (two wheels, a definition list, so each count is read with its name); its radio buttons are one tab stop that picks the active set with the arrow keys. Each item has a menu named for its set, moved with the arrow keys, holding Rename, Duplicate, Export and Delete, and for the active set Apply to card and Versions first. The active set also has an Apply to card button while it has something to apply and, when it has problems, an icon button named for their number that shows or hides the list and says whether it is expanded. Each item keeps room for its button, so nothing moves as sets are picked. Dates read as "Just now" or "2 hours ago", with the full time in a tooltip. New set,
  Rename and Duplicate ask for a name in a dialog whose field takes focus, and `Enter` saves.
  Delete asks first, says the set's audio stays in the Library, and focuses the dialog's Close
  button so `Enter` never deletes by accident. Each save keeps a version; Versions opens a dialog
  that lists them as text, each with a Restore button named by its time. The Library says how many sets use each sample, and Remove
  unused samples, in the list's Library actions menu, names every sample it would delete before it
  does. Each Library sample has a tick
  box; the tick boxes are one tab stop moved with the arrow keys, `Home` and `End`, and `Space`
  ticks one. Tick all shown reads as mixed when only some are ticked. While something is ticked, a
  toolbar in the row above the list (one tab stop, moved with the arrow keys, `Home` and `End`)
  offers Add to slots, Export, Tags…, Role and Remove for just those samples, beside an Untick all
  button. The row keeps its height, so ticking never moves the list; where it is too narrow, the
  toolbar scrolls sideways and the focused button scrolls into view. Remove
  asks first, naming the samples and any a set uses. The same tag picker is everywhere: a popover
  from Tags… beside a Library row, the picked sample, the ticked samples and the import tray; a
  dialog from the chosen sample's Tag button or a kit key's menu. Its New tag field takes focus. The field
  filters the tags as you type and adds a new one with `Enter` or the Add tag button; `Down` moves
  to the tick boxes, one per tag and one tab stop moved with the arrow keys, `Home` and `End`,
  mixed when only some of the samples have the tag. What each change did is a status line, and
  `Escape` closes the picker and returns focus to its button. Each Library row's Tags… button is
  named for its sample; only the picked row's is in the tab order (pick a row, then `Tab`), and
  the others show on hover. A key whose file isn't in the Library has Tags… disabled, saying why. While the Library has no tags, a line where the tag chips would be says what they
  are for. The chosen sample's tags, beside its name, and a slot's in the Tags tab of its edit area, are chips,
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
  `End`, each named with how many samples it would leave. An info button says how one-shots are told
  from loops. Next to them, two number fields filter by the slowest and fastest tempo, described by the
  range they take, and a select filters by musical key, each option saying how many samples it would
  leave. The picked sample's tempo is a number field, saved with `Enter` or on leaving it, and its
  musical key a select. The browser says when a tempo typed is out of range. The picked sample's role
  is a select,
  with a Use button for the role its name suggests while it has none; the ticked samples' toolbar
  has a Role menu, and the list's actions menu gives every sample without a role the one its name
  suggests. While the Library is empty it shows only a line saying so and an Import audio button,
  which opens the Import dialog.
- **The Samples screen.** Like the Synth screen, the chosen sample is a region over the list,
  headed by its name, with Previous sample and Next sample buttons, its tags, a play button, an
  About button whose tooltip lists its details, its role, and Add to slot or Remove from set…;
  More like this, Slice into kit… and Remove… are in its actions menu. Edit, beside
  the name, opens the slot's editor, or a Library sample's audio editor, in a dialog.
  Closing it with an unsaved audio edit asks first. The list is one group of radio buttons, one tab stop moved with the arrow keys; each
  tile is named for its sample and, in the set, its slot. Above it, the crates In this set,
  Library, Not in a set and Just imported are tabs, one tab stop moved with the arrow keys, `Home`
  and `End`, each named with its count. Search covers every crate. Import… beside the search
  opens the Import dialog, a modal shared with the Pads screen, and so does audio dragged anywhere
  onto either screen. Its title bar's Close button and `Escape` close it and return focus to the
  button that opened it. Toasts raised in a dialog, this one or any other, show over the
  dialog's corner rather than behind it. It keeps its tray and options while closed, and a queue keeps running, so
  opening it again from either screen finds them as they were. Once files are in, the list behind
  it turns to Just imported with the newest chosen.
- **Recording.** Record…, beside Import…, opens a modal that starts on its one main button, which
  keeps its place and focus as it goes from Turn on input to Record to Stop. If the browser hasn't
  allowed the microphone yet, the dialog says what it will ask before the button asks it. The input
  and channel selects are disabled, with the reason as their description, until the input is on and
  while a take runs. The level is a meter for each channel, read in dB, which isn't announced as it
  moves; it moves with reduced motion too, as the movement is the reading. What to do next, and a
  warning in words when the input clips, are statuses, in space kept for them. A failure is an alert
  with Try again. `Escape` or Close with a take not saved asks first, in a dialog that starts on
  keeping it. A saved take opens in the audio editor, and closing that returns focus to Record…; if
  the take was cut short, a toast over the editor says why.
- **Sets on a card.** With a card open, each set in Home's list says in words how it stands on the
  card: "On card", "Active on card" or "Not on card", and "On MD-7" and so on over USB, with
  "On card, edited", "On MD-7, edited" or which side changed when the two copies differ. Sets only on
  the card follow in the same list, dashed and marked "Only on card" in text; they have no radio
  button or menu, as they can't be edited here. A set on the card that isn't the active one has a
  Make active button named for it, which asks first in a dialog that starts on Close. Once written, a
  status says which set is active and focus moves to that set's radio button, or its name if it's
  only on the card. The header's list of sets has the same words, and the set switcher's button has
  them for the active set as its description. A menu in the panel's header names the open card, or
  says "MD-7 connected", and holds Close card or Disconnect.
- **Drift.** When the set the card or MD-7 plays differs from the browser's copy, its item says so
  in words, with a note that opens on hover, focus or a press and gives the number of differences
  and which side changed. If only the card changed, its button is Update set, and its menu has
  Revert; its menu has Update set and Save as new set whenever the card changed. Update set asks
  first in a dialog that starts on Close, then a status says it's done and focus moves to the set's
  radio button. The words change without being announced.
- **The MD-7's card over USB.** After Open card, New set's menu has Open MD-7's card over USB
  (and, once it's open, the panel's menu has Disconnect). Apply to card's first dialog has a Send over USB button beside Choose card;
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
  the device and stays until closed. In the Import dialog, once samples are in slots, Put on pads
  puts them on the empty pads, closes the dialog and opens the Pads screen, with focus on its
  content. While it writes, progress is
  announced as a status and the dialog can't be closed; a failure is an alert that says what the
  card still holds. New set is a split button: its main part makes an empty set, and the arrow
  beside it, More set and card actions, is a menu button whose menu holds New set from card, New
  set from zip, Open card and Open MD-7's card over USB. The menu opens on its first item; the arrow keys, `Home` and `End` move, and `Esc`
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
  the sample slots, on hover, keyboard focus, click or tap. `Escape` or a second tap closes it, and
  its text is also the button's description.
- **Editing.** On the
  Synth screen, the chosen patch is a region over the list, headed by its name, with Previous
  patch, Next patch, Tag and Favourite buttons and a full-width Edit sound button under them. The wave
  beside the name drifts slowly, moves with the sound the browser plays, stays still with reduced
  motion, and is
  hidden from assistive technology. On Pads, Samples and Synth, the wave and the grooves behind it
  brighten with the sound the browser plays and dim slowly, so fast playing doesn't flash. The part
  of a sample still to play is dimmed. None of this carries anything the controls don't say.
  The list's header, with the search, stays at the top of the window as the page scrolls, and focus
  never lands beneath it.
  Save, over the list, says how many edits it will save to the MD-7. It and the button beside it, a
  menu of other ways to save, keep their size as the words change. Save stays focusable while it's
  off, described by the reason. Make the card match this browser, in that menu, opens a dialog that
  lists the patches it will save and any that go back to the factory's before anything is written,
  with its Close button focused first.
  The list's patches are list items; each name is a button that shows its patch there and keeps
  focus, marked as the current one, and playing a patch shows it too. Previous and Next step
  through the patches the list shows, round its ends, keep focus, and announce the patch they
  reach. Edit sound (Edit sample for a user patch; disabled and described by the reason when a patch has
  no settings) opens a synth patch's editor in place of the list, at an address of its own, with
  focus on its heading. Double-clicking a patch's name does the same, as a shortcut to the button.
  Patches, or the browser's Back, returns to the same place in the list, with focus on Edit sound,
  or on the patch's name in the list if it was opened from there. The editor's bar stays at the top of the window, and focus never lands
  beneath it. Rename, named for the patch, turns the name into a text field, with the name selected;
  double-clicking the name does the same. Enter keeps what was typed and `Escape` leaves the name as it was,
  both returning focus to Rename; moving focus elsewhere keeps what was typed. An
  empty name is marked invalid: Enter waits for one, and leaving the field keeps the old name. The Save to MD-7 button is described by a status line beside it that says where the
  patch stands: not on the MD-7 yet, on its card, or why it can't be saved. With no changes to save,
  only the description says so; a new name alone has nothing to save, and the line says it's in this browser only. If the card has a
  version from somewhere else, a named, non-modal dialog opens under the button with focus on
  keeping the card's, which `Escape` does too, and focus returns to Save. A
  sample's editor opens in a dialog, and asks first about an unsaved audio edit before it closes.
  Its Close button and `Escape` close it and return focus to Edit sample. Tag, named for the patch, opens the
  Library's tag picker in a dialog; the patch's tags stand beside it as chips. A Juno-106 patch's settings can be changed: each
  panel section is a named group. Its sliders are vertical faders, native sliders, each named by its label
  and giving its value in real units. Each switch is a group of radio buttons named by its label,
  one tab stop moved with the arrow keys, `Home` and `End`. A change is saved as your own version
  of the patch, which the list and the editor mark Edited in text, as they do a renamed one. Reset goes back to the factory
  name and settings at once and becomes Undo reset, keeping focus; both are announced. A DX7 patch's settings
  are changed and saved the same way. Change algorithm opens
  a popover of 32 radio buttons, one tab stop moved with the arrow keys, `Home` and `End`; Enter or
  Escape closes it and returns focus to the button. The diagram beside it is an image whose name
  says which operators are heard, which modulate which and where the feedback goes. The six
  operators are tabs, one tab stop moved the same way, showing one operator's settings at a time, and each
  operator's level is a slider named with its number. Pressing an operator's box in the diagram, or the
  number beside its level, is a pointer shortcut to its tab, and takes focus there. A knob that sets a frequency is described by
  the frequency it gives. Each envelope graph, whose corners can be dragged, is hidden from
  assistive technology beside its labelled rates and levels, which set the same values: number
  fields for a DX7 envelope, faders for a Juno-106 one. The LFO, pitch envelope and the settings
  the MD-7 doesn't play are three more tabs, and the last are described by a note saying that
  changing them isn't heard, which the icon beside their tab shows.
  The Sound design window holds the MD-7's sound controls. Over Bluetooth and with older firmware they
  follow the MD-7 in its Synthesizer mode and may read Not set until they're changed here: the knob is grey and
  points nowhere, with a dash for its value. A line under the controls says what the MD-7 needs until
  it answers, and a More information button in the title bar says more. `Escape` closes that note
  before it closes the window. The filter's curve and the envelope draw what the knobs under them
  say, so assistive technology skips them; each knob's colour is decoration beside its label.
  Each factory patch has a Play button that plays a phrase of about three seconds in the browser;
  it's marked pressed and named Stop while it plays, and its description says the sound is a
  preview from the MD-7's synth engine, not a recording of the instrument. The info button beside
  the patch count shows the same note on hover, focus or press, and Escape closes it. The first
  Play loads the synth, announced as a status, and if it can't play, an alert says why. A patch the synth would
  play as silence is marked Silent in text, and its Play button and the keyboard's keys are
  disabled and described by the reason and what to change.
  On the Synth screen, search comes first, above the banks, and covers every bank: starting a search goes back to All,
  and each bank's count becomes its number of matches, so the bank names say where the matches
  are. The shown patch's tags are chips under its name, each with a button named for the tag that
  takes it off, one tab stop moved with the arrow keys as in the Library; Tags… in its menu
  opens the Library's tag picker in a dialog, suggesting the tags already on patches. Remove from set… asks first, with the dialog's Close button focused, so Enter never clears by accident. While
  the editor is open, `Space` plays and stops its audio unless focus is on a control that uses
  `Space` itself. In a slot's Edit audio tab, Select all (or `Ctrl` or `Command` + `A`; `Escape` clears, and closes the dialog when nothing is selected) and the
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
  In the Library, Slice into kit opens a dialog that replaces the waveform's markers. Radio buttons
  choose between cutting at hits and into equal parts, followed by that choice's one slider. The
  pieces are one radio group moved with the arrow keys, `Home` and `End`, each named by its number, the
  kit key it will go on and its length; `Tab` then reaches the chosen piece's start, a slider with
  the trim markers' keys, whose value is read out in milliseconds and frames. Split piece and Join
  with previous stand in for double-clicking the waveform, and say why when they can't act. The
  number of hits found or equal parts cut, and where the pieces will go, are announced as a status.
- **Screen readers.** Controls have translated accessible names. Firmware-gated controls are
  disabled and say why in their accessible description. Dialogs use the native `<dialog>`
  element and help tips the native popover, so both close with `Esc` and return focus to the
  control that opened them. Progress is announced as a status, and errors as alerts. On Home,
  Pads, Samples and Synth these show as toasts in the bottom corner, so the page never shifts
  under you: errors and warnings stay until dismissed, and results that go by themselves wait while
  the pointer or focus is on them. On any screen, one says when a connected MD-7's firmware is too
  old for the editor, with a link to update it. Inside a dialog, such as the sample editor, they stay in the
  dialog, where they can be reached. Decorative
  discs and the MD-7 wireframe are hidden from assistive technology.
- **Colour and contrast.** Text meets 4.5:1, and the focus ring, the edges of text fields and
  selects, and selected-state markers meet 3:1, against every surface they sit on.
- **Motion.** With reduced motion requested, the platter discs and a patch's wave stand still, the wave and its grooves don't light with the sound, screens appear
  without sliding in, a patch's editor opens and closes at once, struck keys and pads send out no ring, and the nav and mode-switch indicators snap into place.
- **Language.** Every string comes from the locale files and the page's `lang` attribute follows
  the chosen language. British and American English, French, Spanish, German,
  Brazilian Portuguese, Ukrainian and Simplified Chinese are available, and each option in the
  Language list is named and marked up in its own language.
- **Playing patches.** The Synth screen has 13 keys under the shown patch's wave, and the same keys
  under its settings in the editor, which play that patch; a user patch's sample plays at each key's pitch. A key sounds
  for as long as it's held: with `Space` or `Enter`, or with a pointer, even one that slides off
  it. A screen reader's activate plays a short note. The computer keyboard plays the keys too,
  `A` to `K` along the home row with the row above for the black keys, and `Z` and `X` move down
  and up an octave; each key and octave button shows its letter. These single-letter shortcuts
  work anywhere on the Synth screen and in its editor, except in text fields, menus and other dialogs, as on Pads, and never with `Ctrl`, `Command` or `Alt`. While an
  MD-7 is connected, Play on is a group of two radio buttons, Browser and MD-7 (the default), one
  tab stop moved with the arrow keys, `Home` and `End`. Play
  in the Synth screen's list follows the choice too. A user patch plays in the browser whatever
  the choice, and so does a patch whose editor is open if the MD-7's firmware can't play edits
  before they're on its card. The keys are a toolbar with one tab stop
  moved with the arrow keys, `Home` and `End`, each named by its note; a held key shows a dot as
  well as its octave's colour, and so does one whose note is played on a connected MD-7. On a patch that would be silent the keys are disabled and described
  by the reason. Two buttons move the keys down or up an octave and announce the new range; at
  either end the button stays focusable and says why it does nothing. Over them a number and the
  place of a dot among five show the octave, so its colour isn't needed to tell.
- **Floating windows.** Sound design, the virtual MD-7 and the MD-7 Screen drag by their title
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
- **Sound design.** A button in the header, under the set switcher, opens the window over
  any screen and moves focus into it; it stays open as the screen changes. `Escape`, the close
  button or the same button shuts it, and focus returns to the button. Before MIDI is
  allowed, its title bar and the MD-7 Screen's say MIDI isn't connected, and the disabled controls
  are described by the reason. Labels cut short to fit, such as LP24 and Arp tempo, keep their
  whole names for assistive technology, and show them on hover. On a narrow screen the button shows only its icon and keeps its
  name, and the window takes the width of the screen.
- **MD-7 Screen.** A button in the header opens a window that shows an MD-7 screen,
  with or without a device. The step grid on the button is decoration, and its playhead moves only
  while it is hovered or focused, and not with reduced motion. On a narrow screen the button shows only its icon and keeps its name.
  On the home screen the Learn step's Open MD-7 Screen button opens it too; the MD-7 drawing beside
  it is decoration. With an MD-7 on USB the picture is the device's own screen, live; otherwise it is an example,
  and a line of text above it says which. The picture is named by the mode and page and described
  by the words on it. While it is live, a change of mode, page or highlighted row is announced
  politely; other changes, such as a value moving, are not, so turning a disc doesn't talk over the
  user.
- **The Synthesizer page on the MD-7 Screen.** With help off and firmware that shares its values,
  the live page has controls over the six dials, the volume, the sound and the octave. The sound is
  a native select; the rest are native sliders, named in full and giving their value in real units.
  The arrow keys, `Page Up`, `Page Down`, `Home` and `End` turn them, and a pointer drags the dials
  up or down, with `Shift` for fine steps, or presses a step of the octave. Pitch bend returns to
  centre when it is let go or loses focus, which its description says. A change the MD-7 refuses is
  announced in a line under the picture that keeps its place.
- **MIDI / USB and Settings on the MD-7 Screen.** The same goes for the rows of these pages that the
  firmware shares: native switches for the ones that are on or off, native selects for the MIDI
  channel and what the discs do, and a slider for the LED brightness. Bluetooth can't go on while
  USB MIDI is; its switch keeps its focus, says so in its description, and says it under the
  picture when it is pressed. Turning USB MIDI off or USB audio on takes the MD-7 away from the
  editor, so a dialog asks first. On a narrow screen the rows are less than 24 pixels tall; the
  Settings screen has every one of these controls at full size. Since firmware 1.0.5 the MD-7's
  Settings list scrolls, and a row has its control only while the whole row is in sight.
- **Drum Looper on the MD-7 Screen.** On firmware that shares it, each step of each voice is a toggle
  button named by its drum and step. They are one tab stop: the arrow keys move across the steps and
  the voices, `Home` and `End` go to the ends of a row, and Enter or Space adds or takes away the
  hit. The tempo is a slider and play or pause a button. The drums' names are radio buttons, and the
  chosen one's sound, volume, pan and pitch are ordinary controls under the picture. So is the
  loop's swing, a slider with its value in percent and a note beside it on what that means, on
  firmware that has it. On a narrow screen the steps are less than 24 pixels tall. Older firmware
  leaves the page to look at.
- **Modes in the MD-7 Screen.** They are vertical tabs: one tab stop, where the up and down arrows,
  `Home` and `End` move, and Enter or Space chooses. Choosing also switches a connected MD-7, which
  the list's description says, so moving along it alone changes nothing. The list follows the MD-7
  when its mode changes. On firmware that can't be switched from the editor, choosing shows an
  example instead, says why, and offers Back to live. In windows narrower than 768px the tabs give
  way to a native drop-down list, Mode, which does the same.
- **Help in the MD-7 Screen.** The Show help switch, off at first and remembered in this browser, puts numbered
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
  versions, name and new-set-from-card dialogs, the offer of a new version and the out-of-date tab's dialog, the open set switcher, the card panel's import offer, the apply
  dialog, the slot editor's Edit audio
  tab with its Effects menu and an effect dialog, a Library sample's editor and its discard
  question, the loop slicer, the Library's role, kind, tempo and key filters, with the Role menu open, the
  tag picker from a Library row and from a kit key's menu, the
  clear-slot question, the editor settings, the MIDI log, the virtual
  MD-7, the Sound design window offering to connect, that window and the Settings screen reading an MD-7 and after it keeps a value, the USB audio
  question, the Learn the MD-7 guide, a DX7
  patch's settings, an edited Juno-106 and DX7 patch, one being renamed, one being reset, one being saved with its question, the
  Synth screen's keys held, shifted and on a silent patch, and a patch preview loading,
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
