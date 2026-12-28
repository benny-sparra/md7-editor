import type { TranslationOverrides } from './en-GB'

/**
 * American English. i18next falls back from here to British English (`en-GB`), so this holds only
 * the strings whose spelling differs. Add a string here whenever a British English one uses a
 * British spelling (`resources.test.ts` checks).
 */
const enUS = {
  slots: {
    col: { favourite: 'Favorite' },
    favouritesOnly: 'Favorites only',
    favourite: 'Favorite {{name}}',
    action: {
      favourite: 'Add to favorites',
      unfavourite: 'Remove from favorites',
    },
  },
  sampleEdit: {
    tool: { normalise: 'Normalize…' },
    normaliseTitle: 'Normalize',
    op: { normalise: 'Normalized {{where}} to {{db}} dBFS' },
    clips: 'The audio goes past full scale and will clip when saved. Lower the gain or normalize.',
  },
  import: {
    option: { normalise: 'Normalize the peak level' },
  },
  kit: {
    noFavourites: 'No favorites here. Star a sample in the list to keep it handy.',
  },
  patches: {
    favouritesOnly: 'Favorites only',
    favourite: 'Favorite {{name}}',
    now: { favourite: 'Favorite' },
    col: { favourite: 'Favorite' },
  },
  screen: {
    live: { bendSprings: 'It returns to center when you let go or move to another control.' },
  },
  live: { centre: 'Center bend' },
  errors: {
    edit: {
      'value-invalid': 'Enter a level: a number, and 0 dBFS or below for normalize.',
    },
  },
} satisfies TranslationOverrides

export default enUS
