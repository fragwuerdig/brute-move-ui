import type { Page } from '@playwright/test'

/**
 * Colors that the board paints on the inner element of a square. Both
 * react-chessboard 4 and 5 put square styles on the child of `[data-square]`.
 */
export const HIGHLIGHT = {
  selected: 'rgba(59, 130, 246, 0.5)',
  legalTarget: 'radial-gradient',
  lastMove: 'rgba(247, 179, 43, 0.35)',
  check: 'rgba(239, 68, 68, 0.6)',
}

export function square(page: Page, name: string) {
  return page.locator(`[data-square="${name}"]`)
}

/** A piece by its code, such as `wP` or `bN`, on a square. */
export function piece(page: Page, name: string, code: string) {
  return page.locator(`[data-square="${name}"] [data-piece="${code}"]`)
}

/** The style that the board gave the square: highlights, target dots and so on. */
export async function squareStyle(page: Page, name: string) {
  return (await square(page, name).locator('> div').first().getAttribute('style')) ?? ''
}

/** Clicks the squares in order, as a player does to select and move. */
export async function clickSquares(page: Page, ...names: string[]) {
  for (const name of names) await square(page, name).click()
}
