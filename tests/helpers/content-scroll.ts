import type { Page } from "@playwright/test";

const contentViewport = (page: Page) => page.locator("#app-content");

export const scrollPosition = (page: Page) =>
  contentViewport(page).evaluate((element) => element.scrollTop);
