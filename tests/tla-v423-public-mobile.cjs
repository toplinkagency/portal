"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium, webkit, devices } = require("playwright");

const origin = "http://127.0.0.1:8765";
const events = path.resolve(__dirname, "../events");
const html = fs.readFileSync(path.join(events, "index.html"), "utf8");
const manifest = JSON.parse(fs.readFileSync(path.join(events, "version.json"), "utf8"));
const event = {
  id: "00000000-0000-4000-8000-000000000001", slug: "qa-isolado",
  name: "Evento de ensaio", event_date: "2026-12-09", timezone: "America/Sao_Paulo",
  status: "open", registration_enabled: true, rounds: [{
    id: "00000000-0000-4000-8000-000000000002", number: 1, status: "open",
    start_time: "2026-12-09T22:00:00Z", capacity: 8,
    categories: [{ category: "public", total: 8, available: 8, registration_open: true }]
  }]
};

async function checkMobile(engine, device) {
  const browser = await engine.launch();
  try {
    const context = await browser.newContext({
      ...device, timezoneId: "Europe/Lisbon", serviceWorkers: "block"
    });
    let build = manifest.buildId;
    let probes = 0;
    let navigations = 0;
    await context.route("**/*", async route => {
      const url = new URL(route.request().url());
    if(url.pathname.endsWith("/rest/v1/rpc/tla_operational_public_status"))return route.fulfill({headers:{"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"POST, OPTIONS"},...(route.request().method()==="OPTIONS"?{status:204}:{json:{mode:"online"}})});
      if (url.origin !== origin) {
        if (url.pathname === "/functions/v1/tla-public-event" && route.request().method() === "GET") {
          return route.fulfill({ json: event, headers: { "access-control-allow-origin": "*" } });
        }
        return route.abort();
      }
      if (url.pathname === "/version.json") {
        return route.fulfill({ json: { ...manifest, buildId: build } });
      }
      if (url.pathname === "/" || url.pathname === "/index.html") {
        if (url.searchParams.has("tla_html_probe")) probes++;
        if (url.searchParams.has("tla_build")) navigations++;
        return route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: html.replace('name="tla-build-id" content="' + manifest.buildId + '"',
                             'name="tla-build-id" content="' + build + '"')
        });
      }
      return route.continue();
    });

    const page = await context.newPage();
    await page.clock.install();
    await page.goto(origin + "/?slug=" + event.slug);
    const times = page.locator("#rounds .v498-time-value");
    await times.first().waitFor();
    assert.deepEqual(await times.allTextContents(), ["19:00", "22:00"]);
    const layout = await times.evaluateAll(elements => ({
      widths: elements.map(el => {
        const bounds = el.getBoundingClientRect();
        const card = el.closest(".v45-group").getBoundingClientRect();
        return bounds.left >= card.left && bounds.right <= card.right + 1 &&
          parseFloat(getComputedStyle(el).fontSize) <= 32;
      }),
      overflow: document.documentElement.scrollWidth - innerWidth,
      styles: [...document.querySelectorAll('link[rel="stylesheet"]')].map(link => link.href)
    }));
    assert.ok(layout.widths.every(Boolean), "Group time escapes the card or exceeds 32px");
    assert.ok(layout.overflow <= 1, "Horizontal overflow on the public event page");
    assert.equal(new Set(layout.styles).size, layout.styles.length, "Duplicate stylesheet");

    await page.waitForFunction(() => !!window.TLA_APP_UPDATES);
    assert.equal(await page.evaluate(()=>window.TLA_APP_UPDATES.currentBuild),manifest.buildId,"Initial page and manifest must identify the same build");
    // Complete the startup manifest check before changing the test deployment.
    await page.evaluate(()=>window.TLA_APP_UPDATES.check());
    build = "qa-next-deployment";
    const updated = page.waitForURL(url => url.searchParams.get("tla_build") === build);
    await page.clock.fastForward(61000);
    await updated;
    await page.waitForFunction(expected => window.TLA_APP_UPDATES?.currentBuild === expected, build);
    assert.equal(new URL(page.url()).searchParams.get("slug"), event.slug);
    assert.ok(probes >= 1);
    assert.equal(navigations, 1);
    await times.first().waitFor();
    assert.deepEqual(await times.allTextContents(), ["19:00", "22:00"]);
    console.log(device.userAgent + " — group times, CSS and automatic update OK");
  } finally {
    await browser.close();
  }
}

(async () => {
  await checkMobile(chromium, devices["Pixel 7"]);
  await checkMobile(webkit, devices["iPhone 13"]);
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
