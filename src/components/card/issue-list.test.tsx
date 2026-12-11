import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import type { Issue } from '@/lib/card/types'
import { IssueList } from './issue-list'

afterEach(cleanup)

const micTake = (path: string): Issue => ({
  code: 'mic-take.may-be-corrupt',
  severity: 'info',
  path,
})

describe('IssueList', () => {
  it('calls the mildest severity a notice, so it can’t be read as a musical note', () => {
    render(
      <IssueList
        issues={[micTake('MIC_TAKE_1.WAV'), micTake('MIC_TAKE_2.WAV')]}
        fixFor={() => null}
        none=""
      />,
    )
    expect(screen.getByRole('group', { name: 'Notices: good to know (2)' })).toBeTruthy()
  })
})
