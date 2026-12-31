/*
 * Takes the pictures of the app for the README, from the sample agents. Free. Needs Google Chrome.
 *   npm run pictures
 */
import { join } from "node:path";
import { chrome, clear, folder, start } from "../tests/chrome";
import { standIn } from "../tests/stand-in";

const to = (name: string) => join(import.meta.dirname, `../docs/pictures/${name}.png`);
const model = await standIn();
try {
  const [{ open }, copy] = await Promise.all([chrome(), start(folder("pictures"), 47911, model.url)]);
  const page = await open(copy.link);
  await page.size(1280, 800, 1.25);
  await page.look("light");
  await page.run(`await until(() => title() === "Welcome to Crossexam");`);
  await page.shot(to("welcome"));
  await page.run(`await click("Skip all this"); await click("Hide"); [...document.querySelectorAll(".entries a")].filter((a) => a.textContent.includes("Saver booking, sick child")).at(-1).click();
    await wait(400); document.querySelector(".issue button").click(); await until(() => document.querySelector("mark")); document.activeElement.blur();`);
  await page.shot(to("conversations"));
  for (const name of ["results", "rules"]) {
    await page.run(`document.querySelector('nav a[href="/loftline/${name}"]').click(); await until(() => location.pathname.endsWith("${name}")); await wait(300);`);
    await page.shot(to(name));
  }
} finally {
  await clear();
  model.close();
}
