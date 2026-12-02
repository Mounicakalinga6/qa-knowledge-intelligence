// @ts-check
// FIXTURE: fictional library app, used only to test the knowledge tools.
import { test, expect } from '@playwright/test';

test.describe('FIXTURE Checkout desk', () => {
  test('FIXTURE checking out a book lowers the number of available copies', async ({ catalogPage, loanPage }) => {
    await catalogPage.openBook('FIXTURE-BOOK-7');
    await loanPage.borrow('FIXTURE-MEMBER-1');
    await expect(catalogPage.availableCopies).toHaveText('2 copies available');
  });

  test('FIXTURE searching the catalogue by author lists only that author', async ({ catalogPage }) => {
    await catalogPage.searchByAuthor('Fixture Author');
    await expect(catalogPage.resultAuthors).toHaveText(['Fixture Author', 'Fixture Author']);
  });

  test('FIXTURE a book on loan can be reserved for the next member', async ({ catalogPage, reservationPage }) => {
    await catalogPage.openBook('FIXTURE-BOOK-9');
    await reservationPage.reserve('FIXTURE-MEMBER-3');
    await expect(reservationPage.queuePosition).toHaveText('Position 1 in queue');
  });
});
