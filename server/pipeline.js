import { readFile } from "fs/promises";
import * as cheerio from "cheerio";
import fetch from "node-fetch";

/**
 * Parse the XLS file (actually HTML exported from Monday/CRM).
 * Handles duplicate column names (שם, ת.ז. appear for both student and emergency contact).
 */
export async function parseXls(filePath) {
  const html = await readFile(filePath, "utf-8");
  const $ = cheerio.load(html);

  const rows = [];
  const table = $("table").first();
  if (!table.length) throw new Error("לא נמצאה טבלה בקובץ");

  // Extract headers from first row
  const headerCells = table.find("tr").first().find("td, th");
  const headers = [];
  const seenHeaders = {};

  headerCells.each((i, el) => {
    let name = $(el).text().trim();
    if (seenHeaders[name] !== undefined) {
      name = `${name} (איש קשר חירום)`;
    } else {
      seenHeaders[name] = i;
    }
    headers.push(name);
  });

  // Extract data rows
  table
    .find("tr")
    .slice(1)
    .each((_, tr) => {
      const record = {};
      $(tr)
        .find("td")
        .each((i, td) => {
          if (i < headers.length) {
            const val = $(td).text().trim();
            record[headers[i]] = val || null;
          }
        });
      if (Object.keys(record).length > 0) {
        rows.push(record);
      }
    });

  return rows;
}

/**
 * Fetch waiver dates for all student IDs from Senzey.
 * Calls onProgress(done, total, errors) periodically.
 */
export async function fetchAllWaivers(ids, cookies, onProgress) {
  const URL_BASE = "https://shekel.senzey.com/clientsview.php?id=";
  const WAIVER_PATTERN =
    /אישור ויתור סודיות<\/td>\s*<td class="digit">(\d{2}\/\d{2}\/\d{4} \d{2}:\d{2})<\/td>/g;
  const CONCURRENCY = 10;

  const results = {};
  let done = 0;
  let errors = 0;

  // Process in batches
  for (let i = 0; i < ids.length; i += CONCURRENCY) {
    const batch = ids.slice(i, i + CONCURRENCY);
    const promises = batch.map(async (id) => {
      try {
        const resp = await fetch(`${URL_BASE}${id}`, {
          headers: { Cookie: cookies },
        });
        const html = await resp.text();
        const dates = [];
        let match;
        while ((match = WAIVER_PATTERN.exec(html)) !== null) {
          dates.push(match[1]);
        }
        WAIVER_PATTERN.lastIndex = 0;
        results[id] = dates;
      } catch (err) {
        results[id] = [];
        errors++;
      }
      done++;
      onProgress(done, ids.length, errors);
    });
    await Promise.all(promises);
  }

  return results;
}

/**
 * Inject student and waiver data into the HTML template.
 */
export function injectIntoTemplate(template, students, waivers) {
  let html = template;

  const studentsJson = JSON.stringify(students, null, 2);
  html = html.replace(
    /const STUDENTS_RAW = \[.*?\];/s,
    `const STUDENTS_RAW = ${studentsJson};`
  );

  const waiversJson = JSON.stringify(waivers, null, 2);
  html = html.replace(
    /const WAIVERS_RAW = \{.*?\};/s,
    `const WAIVERS_RAW = ${waiversJson};`
  );

  return html;
}
