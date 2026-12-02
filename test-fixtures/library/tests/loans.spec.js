// @ts-check
// FIXTURE: fictional library app, used only to test the knowledge tools.
import { test, expect } from '@playwright/test';

test.describe('FIXTURE Loans', () => {
  test('FIXTURE borrowing a book decreases the available copy count', async ({ catalogPage, loanPage }) => {
    await catalogPage.openBook('FIXTURE-BOOK-7');
    await loanPage.borrow('FIXTURE-MEMBER-1');
    await expect(catalogPage.availableCopies).toHaveText('2 copies available');
  });

  test('FIXTURE returning a book increases the available copy count', async ({ catalogPage, loanPage }) => {
    await loanPage.returnBook('FIXTURE-BOOK-7', 'FIXTURE-MEMBER-1');
    await catalogPage.openBook('FIXTURE-BOOK-7');
    await expect(catalogPage.availableCopies).toHaveText('3 copies available');
  });

  test('FIXTURE an overdue loan shows a late fee on the member account', async ({ accountPage }) => {
    await accountPage.open('FIXTURE-MEMBER-2');
    await expect(accountPage.lateFee).toHaveText('Late fee: 1.50');
  });
});
