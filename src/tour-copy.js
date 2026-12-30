// Every word a user sees in the two tours. Keyed by stop id (see the plan's stop ids).
// Voice rules: branding/BRAND.md section 2. Each stop body is at most 2 sentences.
export const TOUR_COPY = {
  ui: {
    next: 'Next',
    back: 'Back',
    end: 'End tour',
    finish: 'Finish',
    skip: 'Skip this step',
    busy: "Finish what you're doing first, then start the tour.",
    progress: (n, total) => `${n} of ${total}`,
  },

  // The slides on a fresh install, before the start window (Ali, 2026-12-30). Help > What ShotRef does shows them again.
  slides: {
    build: { title: 'Build the scene', text: 'Put people, cars and furniture on the floor and show them where to walk.' },
    move: { title: 'Move the camera', text: 'Pick a ready-made move or draw your own path, and see the picture as you work.' },
    ask: { title: 'Ask the Assistant', text: 'Say what you want in your own words. It builds the scene and moves the camera for you.', note: 'It needs your own Anthropic key. Anthropic charges for each request.' },
    export: { title: 'Export for your AI video tool', text: 'Get the clip, a written prompt and the first and last frame in one file.' },
    // in the pictures
    panel: { name: 'Assistant', said: 'A rainy street at night. Two police cars block the road, lights flashing. A man walks towards them. Circle him slowly.', did: ['Built a street with trees, two police cars and a man', 'Night and rain, lights flashing', 'Camera circles him, 5 s'], field: 'Ask for a change' },
    cards: { clip: 'Clip', prompt: 'Prompt', promptText: 'A rainy street at night. A man walks towards two police cars, lights flashing. The camera circles him.', frames: 'First and last frame' },
    skip: 'Skip', back: 'Back', next: 'Next', start: 'Choose a shot', close: 'Close',
    of: (n, total) => `Slide ${n} of ${total}`,
  },

  // The start screen on a fresh install (UX 1.13 item 10): only this, no welcome box or Quick start page.
  start: {
    title: 'Make a reference clip for your AI video',
    // the page Show me how
    guide: 'Your first shot, step by step',
    guideText: 'Three small steps on the real screen: add someone, move the camera, export.',
    demo: 'Look around in an example',
    demoText: 'A car chase in one 30-second shot. Play it, then move anything in it.',
    // beside the group's heading while a shot plays: one short line (the full sentence is in src/templates.js)
    shots: {
      't-walk': 'They walk to us. The camera moves back.', 't-behind': 'They walk off. The camera follows.', 't-side': 'They run. The camera tracks alongside.',
      't-push': 'They turn to us. The camera moves in.', 't-orbit': 'The camera circles someone standing.', 't-reveal': 'The camera rises behind them over a city.', 't-sit': 'They enter and sit. The camera slides along.',
      't-talk': 'A two-shot, then over each shoulder.', walktalk: 'Two people walk. The camera leads them.', 't-car': 'The camera runs beside it, then ahead.', 't-out': 'They open the door, get out and walk off.', 't-product': 'A slow, close circle round an object.',
      cafe: 'Two people seated at a small table.', street: 'Buildings, lamps and a car driving by.', marks: 'One person, and floor marks A, B and C.', empty: 'Just the floor and the camera.',
    },
    walk: 'Show me how to make someone walk',
    move: 'Show me how to move the camera',
  },

  // The 3-step guide after the start screen: each step points at the real control and moves on once it is done.
  guide: {
    skip: 'Skip',
    'g-add': 'Add people and props: click one on the left, then click the floor.',
    'g-move': 'Click 2 Frame, then pick a camera move.',
    'g-export': 'Click 3 Export, then Export for AI to get the video, prompt and first and last frames in one zip.',
    // after a template: the shot is finished, so nothing here asks for a change
    'g-play': 'This shot is ready. Press Play to watch it.',
    'g-box': 'Pick an action or open All actions to see more. Preview the change before you click Do it.',
    // a message once the third step is done
    done: "That's your first reference clip. The full tour is in Help.",
  },

  // Help window, How do I... tab: each row's Show me points at the real control.
  howTo: {
    tab: 'How do I…',
    show: 'Show me',
    note: 'Show me points at the control on screen.',
    // the line under the title where the answer is in the "What do you want to do?" box
    inBox: {
      walk: 'Pick Walk…, then where they should go.',
      follow: 'Pick Follow…, then who.',
      move: 'Pick Move…, then one of the moves.',
    },
    rows: [
      ['walk', 'Make someone walk'],
      ['follow', 'Make the camera follow a person'],
      ['move', 'Give the camera a move'],
      ['lens', 'Change the lens'],
      ['weather', 'Make it rain or snow'],
      ['picture', 'Take a picture of one moment'],
      ['export', 'Export a video and prompt for AI'],
      ['save', 'Save and reopen my work'],
    ],
  },

  // The ? menu, and the Windows app's Help menu.
  menu: {
    demo: 'Car chase demo',
    how: 'How do I\u2026',
    slides: 'What ShotRef does',
    quick: 'Take the quick tour',
    hands: 'Try it hands-on',
  },

  // The Help window's Tour tab: the line above the tour buttons (the Quick start steps sit under them).
  helpPage: {
    lead: 'Want a guided walk round the screen first?',
    slides: 'What ShotRef does',
    quick: 'Take the quick tour',
    hands: 'Try it hands-on',
  },

  // Quick tour: look, no touching.
  basic: {
    'b-welcome': {
      title: 'A quick look round',
      text: 'This takes about a minute. Nothing here changes your scene.',
    },
    'b-steps': {
      title: 'The three steps',
      text: 'Work left to right: Build the scene, Frame the shot, then Export. The keys 1, 2 and 3 jump between them.',
    },
    'b-add': {
      title: 'The Add tab',
      text: 'People and props wait here: click one, then click the floor to place it. In Frame and Export this panel folds away to give the picture room, and its Add and Items buttons bring it back.',
    },
    'b-picture': {
      title: 'The picture',
      text: 'Drag to orbit, right-drag to pan and scroll to zoom. In the build view, a middle-drag orbits even over a person or a prop. Right-click anything for its menu.',
    },
    'b-view': {
      title: 'Three ways to look',
      text: 'Editor is your free view, Top is the floor plan and Camera is the shot itself. Split view shows both. View above the editor has zoom, reset and snapping.',
    },
    'b-panel': {
      title: 'The right-hand panel',
      text: 'Choose the tab with the person or item’s name to change it. Scene always has lighting and weather. Words describes the shot.',
    },
    'b-timeline': {
      title: 'The timeline',
      text: 'Each diamond is a moment you set. Drag one to change when it happens.',
    },
    'b-file': {
      title: 'The File menu',
      text: 'New, open, save and export all live here. Save here to keep a project file you can reopen.',
    },
    'b-gear': {
      title: 'Advanced, Preferences and Help',
      titleDesk: 'Advanced and Preferences',
      text: 'Switch on Advanced when you want finer control. The gear opens Preferences. The question mark opens Help and the tours.',
      textSolo: 'Switch on Advanced when you want finer control. The gear opens Preferences. The question mark opens Help and this tour.',
      textDesk: 'Switch on Advanced when you want finer control. The gear opens Preferences. The File and Help menus are in the bar at the top of the window.',
    },
    'b-bye': {
      title: 'That is the lot',
      text: 'The hands-on tour has you try each part for real. Both tours are in the Help menu whenever you want them.',
      textSolo: 'You know where everything is now. The tour is in the Help menu whenever you want it again.',
      // the web and claude.ai pages have a Help button
      textWeb: 'The hands-on tour has you try each part for real. Both tours are in Help, top right, whenever you want them.',
      textSoloWeb: 'You know where everything is now. The tour is in Help, top right, whenever you want it again.',
    },
  },

  // Hands-on tour: do it. "done" shows with the tick on stops that wait for you.
  hands: {
    'h-welcome': {
      title: 'A practice stage',
      text: 'This is a practice stage. Your scene comes back when the tour ends.',
    },
    'h-build': {
      title: 'Start at Build',
      text: 'Click Build. This step is for placing people and props.',
      done: 'Opened',
    },
    'h-place': {
      title: 'Place a person',
      text: 'Click Man, Woman or Child, then click the floor. They stand on that spot, ready for blocking.',
      done: 'Placed',
    },
    'h-drag': {
      title: 'Move them',
      text: 'Drag the person to a new spot on the floor. This is blocking, the ShotRef way.',
      done: 'Moved',
    },
    'h-rightclick': {
      title: 'Right-click for options',
      text: 'Right-click the person to see what you can do with them. Press Esc to close the menu and stay in the tour.',
      done: 'Opened',
    },
    'h-scenetab': {
      title: 'The Items tab',
      text: 'Click Items to list everything in the shot, plus the sun. Select anything from the list to work on it.',
      done: 'Opened',
    },
    'h-top': {
      title: 'Look from above',
      text: 'Click Top, or press T, for the floor plan. It is the quickest way to check where everyone stands.',
      done: 'Switched',
    },
    'h-camera': {
      title: 'Look through the camera',
      text: 'Click Camera, or press C, to see the shot as the AI model will see it.',
      done: 'Switched',
    },
    'h-cambar': {
      title: 'The camera bar',
      text: 'Set start and Set end save the first and last framing, and the camera moves between them. Record lets you operate the camera live, and Location photo puts a real place behind the scene.',
    },
    'h-focus': {
      title: 'Keep someone sharp',
      text: 'The tour framed the person for you. Click them with the middle mouse button (the wheel): they stay sharp, also when they or the camera move. On a trackpad, right-click them and choose Pull focus here.',
      done: 'Focused',
    },
    'h-play': {
      title: 'Play the shot',
      text: 'Click Play, or press Space, to run the shot from start to end.',
      done: 'Playing',
    },
    'h-key': {
      title: 'Keyframes',
      text: 'Key saves the selected item\'s position at the playhead. Blue tags on the timeline mark changes in a person\'s action.',
    },
    'h-shots': {
      title: 'Shots',
      text: 'Choose + New, then New shot for another angle on the same action.',
    },
    'h-take': {
      title: 'Takes',
      text: 'Choose + New, then New take for another try at the whole scene. The Take menu appears above when you have two.',
    },
    'h-gear': {
      title: 'Advanced mode',
      text: 'Switch this on when you want finer control. Leave it off for now.',
    },
    'h-export': {
      title: 'Export',
      text: 'Click Export. Export for AI makes one zip with the video, prompt and first and last frames. You can also save just one part.',
      done: 'Opened',
    },
  },
};
