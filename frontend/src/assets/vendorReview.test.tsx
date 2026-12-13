import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { VendorReview, isReviewOverdue, todayIso } from './vendorReview'

describe('vendor review date', () => {
  it('formats today in local time as yyyy-mm-dd', () => {
    expect(todayIso(new Date(2027, 0, 5))).toBe('2027-01-05')
  })

  it('is overdue only after the date, not on the day, and never without a date', () => {
    expect(isReviewOverdue({ nextReviewOn: '2026-12-11' }, '2026-12-12')).toBe(true)
    expect(isReviewOverdue({ nextReviewOn: '2026-12-12' }, '2026-12-12')).toBe(false)
    expect(isReviewOverdue({ nextReviewOn: null }, '2026-12-12')).toBe(false)
  })

  it('shows the date, with the late marker once it has passed', () => {
    const { rerender } = render(<VendorReview asset={{ nextReviewOn: '2999-03-31' }} />)
    expect(screen.getByText(/Próxima revisão: 31\/03\/2999/)).toBeInTheDocument()
    expect(screen.queryByText(/Revisão atrasada/)).not.toBeInTheDocument()

    rerender(<VendorReview asset={{ nextReviewOn: '2020-01-02' }} />)
    expect(screen.getByText(/Próxima revisão: 02\/01\/2020/)).toBeInTheDocument()
    expect(screen.getByText(/Revisão atrasada/)).toBeInTheDocument()
  })

  it('shows nothing without a date', () => {
    const { container } = render(<VendorReview asset={{ nextReviewOn: null }} />)
    expect(container).toBeEmptyDOMElement()
  })
})
