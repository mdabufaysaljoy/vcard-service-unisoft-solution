import type { Locator, Page } from '@playwright/test';

/** Follow the same summary controls a user opens before editing a collapsed field. */
export async function reveal(locator: Locator): Promise<Locator> {
  await locator.waitFor({ state: 'attached' });
  for (const section of await locator
    .locator('xpath=ancestor::details')
    .all()) {
    if ((await section.getAttribute('open')) === null)
      await section.locator(':scope > summary').click();
  }
  return locator;
}

export async function choose(page: Page, label: string, value: string) {
  const native = page.getByRole('combobox', {
    name: new RegExp('^' + label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
    includeHidden: true,
  });
  if (await native.count()) {
    await (await reveal(native)).selectOption(value);
    return;
  }
  const group = page.getByRole('group', {
    name: label === 'Card template' ? 'Card templates' : label,
    exact: true,
    includeHidden: true,
  });
  await reveal(group);
  const text = value[0]!.toUpperCase() + value.slice(1);
  await group
    .getByRole('button', {
      includeHidden: true,
      name: new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'),
    })
    .click();
}

export function choice(page: Page, label: string, value: string) {
  return page
    .getByRole('group', { name: label, exact: true, includeHidden: true })
    .getByRole('button', {
      name: new RegExp(value + '$', 'i'),
      includeHidden: true,
    });
}
