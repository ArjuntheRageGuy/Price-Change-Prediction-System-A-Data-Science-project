
    const baseItems = [
      { name: "Rice", label: "Rice · regular milled", icon: "🌾", current: 47.07, unit: "kg", change: 1.8, outlook: 2.4 },
      { name: "Chicken", label: "Chicken · whole dressed", icon: "🍗", current: 208.40, unit: "kg", change: 2.6, outlook: 3.2 },
      { name: "Pork", label: "Pork · kasim", icon: "🥩", current: 342.80, unit: "kg", change: -0.7, outlook: -1.1 },
      { name: "Tomato", label: "Tomato · local", icon: "🍅", current: 86.30, unit: "kg", change: 8.4, outlook: 11.6 },
      { name: "Onion", label: "Red onion · local", icon: "🧅", current: 112.50, unit: "kg", change: -3.2, outlook: -2.0 },
      { name: "Egg", label: "Egg · medium", icon: "🥚", current: 8.75, unit: "piece", change: 0.6, outlook: 1.4 },
      { name: "Garlic", label: "Garlic · imported", icon: "🧄", current: 164.20, unit: "kg", change: 1.1, outlook: 1.8 },
      { name: "Tilapia", label: "Tilapia · fresh", icon: "🐟", current: 145.60, unit: "kg", change: -1.4, outlook: -0.8 }
    ];

    const regionFactors = { "Metro Manila": 1, "Central Luzon": .94, "Cebu City": 1.06, "Davao City": .98 };
    const regionMoves = { "Metro Manila": 0, "Central Luzon": -.4, "Cebu City": .7, "Davao City": -.2 };
    const svgNS = "http://www.w3.org/2000/svg";
    const regionSelect = document.getElementById("region-select");
    const commoditySelect = document.getElementById("commodity-select");
    const rows = document.getElementById("commodity-rows");
    let activeRegion = regionSelect.value;
    let activeCommodity = commoditySelect.value;
    const defaultRegionOptions = regionSelect.innerHTML;
    const defaultCommodityOptions = commoditySelect.innerHTML;
    const defaultUi = {
      headingSubtitle: document.querySelector(".heading-row .subtitle").textContent,
      badgeText: document.getElementById("data-mode-badge").lastChild.textContent,
      chartTitle: document.querySelector(".dashboard-grid .panel-title").textContent,
      chartSubtitle: document.querySelector(".dashboard-grid .panel-subtitle").textContent,
      legend: Array.from(document.querySelectorAll(".chart-legend .legend-item"), item => item.textContent.trim()),
      forecastTitle: document.querySelector("#forecast .panel-title").textContent,
      confidence: document.querySelector("#forecast .confidence").textContent,
      forecastBottomLabels: Array.from(document.querySelectorAll(".forecast-bottom div > span:first-child"), label => label.textContent),
      tableTitle: document.querySelector(".table-header .panel-title").textContent,
      tableSubtitle: document.querySelector(".table-header .panel-subtitle").textContent,
      tableHeaders: Array.from(document.querySelectorAll(".table-panel thead th"), cell => cell.textContent),
      modelTitle: document.getElementById("model-title").textContent,
      modelIntro: document.querySelector(".model-lab-intro").textContent,
      modelDisclaimer: document.querySelector(".model-note").textContent,
      modelOutputTitle: document.querySelector(".model-output h3").textContent,
      disclaimer: document.querySelector(".disclaimer").textContent
    };
    let uploadedIsSnapshot = false;
    let snapshotViewActive = false;
    let historyViewActive = false;
    let historyOptionsConfigured = false;
    let preferredSnapshotName = "";
    let previousCommodity = activeCommodity;
    let previousRegion = activeRegion;

    function price(item, region) { return item.current * regionFactors[region]; }
    function pct(item, region) { return item.outlook + regionMoves[region]; }
    function currency(value) { return "₱" + value.toFixed(2); }
    function nextExportFilename(filename) {
      const count = exportCounts.get(filename) || 0;
      exportCounts.set(filename, count + 1);
      if (count === 0) return filename;
      const extensionIndex = filename.lastIndexOf(".");
      return extensionIndex < 0
        ? `${filename}(${count})`
        : `${filename.slice(0, extensionIndex)}(${count})${filename.slice(extensionIndex)}`;
    }
    let uploadedRecords = null;
    let uploadedSource = "";
    let skippedCsvRows = 0;
    let csvHasRegion = false;
    let isDaFeed = false;
    let historyModeIsDaFeed = false;
    let dataSelectionChanged = false;
    let daFeedReportCount = 0;
    const exportCounts = new Map();

    function dateKey(date) {
      return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    }

    function formatGuideDate(date) {
      return new Intl.DateTimeFormat("en-PH", { year: "numeric", month: "short", day: "numeric" }).format(date);
    }

    function renderForecastSubtitle(name, detail, isSnapshot) {
      const subtitle = document.querySelector("#forecast .panel-subtitle");
      const commodity = document.createElement("span");
      commodity.id = "forecast-commodity";
      commodity.textContent = name;
      subtitle.replaceChildren(document.createTextNode("For "), commodity);
      if (isSnapshot) {
        subtitle.append(document.createTextNode(` · ${detail || "Price guide"}`));
      } else {
        const region = document.createElement("span");
        region.className = "region-name";
        region.textContent = detail;
        subtitle.append(document.createTextNode(" in "), region);
      }
    }

    function parseCsv(text) {
      const matrix = [];
      let row = [], field = "", quoted = false;
      for (let index = 0; index < text.length; index++) {
        const character = text[index];
        if (quoted) {
          if (character === '"' && text[index + 1] === '"') {
            field += '"';
            index++;
          } else if (character === '"') {
            quoted = false;
          } else {
            field += character;
          }
        } else if (character === '"' && field.length === 0) {
          quoted = true;
        } else if (character === ",") {
          row.push(field.trim());
          field = "";
        } else if (character === "\n" || character === "\r") {
          if (character === "\r" && text[index + 1] === "\n") index++;
          row.push(field.trim());
          if (row.some(value => value !== "")) matrix.push(row);
          row = [];
          field = "";
        } else {
          field += character;
        }
      }
      if (quoted) throw new Error("CSV contains an unclosed quoted field.");
      if (field || row.length) {
        row.push(field.trim());
        if (row.some(value => value !== "")) matrix.push(row);
      }
      if (matrix.length < 2) throw new Error("CSV needs a header row and at least one observation.");
      const normalizeHeader = value => value.replace(/^\uFEFF/, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
      const headers = matrix[0].map(normalizeHeader);
      const headerIndex = names => headers.findIndex(header => names.includes(header));
      const dateIndex = headerIndex(["date", "guide date", "report date", "observation date"]);
      const commodityIndex = headerIndex(["commodity", "item", "product"]);
      const priceIndex = headerIndex(["price", "midpoint", "average price", "daily average php"]);
      const regionIndex = headerIndex(["region", "market", "market area"]);
      const lowIndex = headerIndex(["price low", "low price", "price range low", "low price range", "range low", "low", "minimum price", "min price", "lowest price"]);
      const highIndex = headerIndex(["price high", "high price", "price range high", "high price range", "range high", "high", "maximum price", "max price", "highest price"]);
      const unitIndex = headerIndex(["unit", "unit of measure", "uom"]);
      const categoryIndex = headerIndex(["category", "commodity category"]);
      const sourceIndex = headerIndex(["source", "data source"]);
      const hasPriceRange = lowIndex >= 0 && highIndex >= 0;
      if (dateIndex < 0 || commodityIndex < 0 || (priceIndex < 0 && !hasPriceRange)) {
        throw new Error("Required CSV columns are date, commodity, and price (or daily_average_php), or date, commodity, price_low, and price_high. Region is optional.");
      }
      let skipped = 0;
      const records = [];
      matrix.slice(1).forEach(values => {
        const dateValue = values[dateIndex] || "";
        const date = new Date(dateValue);
        const commodity = (values[commodityIndex] || "").trim();
        const priceValue = priceIndex < 0 ? NaN : Number((values[priceIndex] || "").replace(/[₱,\s]/g, ""));
        const lowValue = lowIndex < 0 ? NaN : Number((values[lowIndex] || "").replace(/[₱,\s]/g, ""));
        const highValue = highIndex < 0 ? NaN : Number((values[highIndex] || "").replace(/[₱,\s]/g, ""));
        const validRange = Number.isFinite(lowValue) && lowValue > 0 &&
          Number.isFinite(highValue) && highValue >= lowValue;
        const region = regionIndex < 0 ? "" : (values[regionIndex] || "").trim();
        if (!commodity || !dateValue || !Number.isFinite(date.getTime()) ||
            (!validRange && (!Number.isFinite(priceValue) || priceValue <= 0))) {
          skipped++;
          return;
        }
        records.push({
          date,
          commodity,
          price: validRange ? (lowValue + highValue) / 2 : priceValue,
          priceLow: validRange ? lowValue : null,
          priceHigh: validRange ? highValue : null,
          unit: unitIndex < 0 ? "" : (values[unitIndex] || "").trim(),
          category: categoryIndex < 0 ? "" : (values[categoryIndex] || "").trim(),
          source: sourceIndex < 0 ? "" : (values[sourceIndex] || "").trim(),
          region
        });
      });
      if (!records.length) throw new Error("No valid price observations found. Check the date and positive numeric price columns.");
      const dateCount = new Set(records.map(record => dateKey(record.date))).size;
      return {
        records,
        skipped,
        hasRegion: regionIndex >= 0,
        isSnapshot: dateCount === 1
      };
    }

    function setSnapshotMode(enabled) {
      if (enabled === snapshotViewActive) return;
      snapshotViewActive = enabled;
      if (enabled) {
        previousCommodity = activeCommodity;
        document.querySelector(".stats").style.display = "none";
        document.querySelector(".date-control").style.display = "none";
        document.querySelector(".model-layout").style.display = "none";
        document.getElementById("train-button").disabled = true;
        document.querySelector(".heading-row .subtitle").textContent = "Browse the uploaded guide's published prices and ranges.";
        document.getElementById("data-mode-badge").lastChild.textContent = "Uploaded price guide";
        document.querySelector(".dashboard-grid .panel-title").textContent = "Price guide range";
        document.querySelector(".dashboard-grid .panel-subtitle").textContent = "Published low/high prices and midpoint for the selected item";
        const legend = document.querySelectorAll(".chart-legend .legend-item");
        legend[0].lastChild.textContent = "Published range";
        legend[1].lastChild.textContent = "Midpoint";
        document.querySelector("#forecast .panel-title").textContent = "Price guide snapshot";
        document.querySelector("#forecast .confidence").textContent = "UPLOADED GUIDE";
        document.querySelector(".table-header .panel-title").textContent = "Uploaded price guide";
        document.querySelector(".table-header .panel-subtitle").textContent =
          `Published prices · ${uploadedRecords.length ? formatGuideDate(uploadedRecords[0].date) : ""} · region not specified in source`;
        ["Commodity", "Category", "Unit", "Price low", "Price high", "Midpoint"].forEach((label, index) => {
          document.querySelectorAll(".table-panel thead th")[index].textContent = label;
        });
        document.getElementById("model-title").textContent = "Single-date price guide";
        document.querySelector(".model-lab-intro").textContent = "This upload is a one-date price guide. The guide is displayed below; a time-series forecast needs multiple dates for the same item.";
        document.querySelector(".model-output h3").textContent = "No time-series forecast";
        document.querySelector(".model-note").textContent = "A single-date price guide can show the published low/high range and midpoint, but cannot measure price changes or validate a forecast.";
        document.querySelector(".disclaimer").textContent = "Uploaded price-guide data is shown as published. It is not a live DA feed, and one date is not enough to forecast future prices.";
      } else {
        document.querySelector(".stats").style.display = "";
        document.querySelector(".date-control").style.display = "";
        document.querySelector(".model-layout").style.display = "";
        document.getElementById("train-button").disabled = false;
        document.querySelector(".heading-row .subtitle").textContent = defaultUi.headingSubtitle;
        document.getElementById("data-mode-badge").lastChild.textContent = defaultUi.badgeText;
        document.querySelector(".dashboard-grid .panel-title").textContent = defaultUi.chartTitle;
        document.querySelector(".dashboard-grid .panel-subtitle").textContent = defaultUi.chartSubtitle;
        const legend = document.querySelectorAll(".chart-legend .legend-item");
        legend[0].lastChild.textContent = defaultUi.legend[0];
        legend[1].lastChild.textContent = defaultUi.legend[1];
        document.querySelector("#forecast .panel-title").textContent = defaultUi.forecastTitle;
        document.querySelector("#forecast .confidence").textContent = defaultUi.confidence;
        document.querySelectorAll(".forecast-bottom div > span:first-child").forEach((label, index) => {
          label.textContent = defaultUi.forecastBottomLabels[index];
        });
        document.querySelector(".table-header .panel-title").textContent = defaultUi.tableTitle;
        document.querySelector(".table-header .panel-subtitle").textContent = defaultUi.tableSubtitle;
        document.querySelectorAll(".table-panel thead th").forEach((cell, index) => { cell.textContent = defaultUi.tableHeaders[index]; });
        document.getElementById("model-title").textContent = defaultUi.modelTitle;
        document.querySelector(".model-lab-intro").textContent = defaultUi.modelIntro;
        document.querySelector(".model-output h3").textContent = defaultUi.modelOutputTitle;
        document.querySelector(".model-note").textContent = defaultUi.modelDisclaimer;
        document.querySelector(".disclaimer").textContent = defaultUi.disclaimer;
        commoditySelect.innerHTML = defaultCommodityOptions;
        activeCommodity = previousCommodity;
        const item = baseItems.find(entry => entry.name === activeCommodity) || baseItems[0];
        renderForecastSubtitle(item.name, activeRegion, false);
        document.getElementById("price-chart").setAttribute("aria-label", "Observed and forecast market price chart");
      }
    }

    function setHistoryMode(enabled) {
      if (enabled === historyViewActive &&
          (!enabled || historyModeIsDaFeed === isDaFeed)) return;
      historyViewActive = enabled;
      if (enabled) {
        historyModeIsDaFeed = isDaFeed;
        previousCommodity = baseItems.some(item => item.name === activeCommodity) ? activeCommodity : previousCommodity;
        previousRegion = Array.from(regionSelect.options).some(option => option.value === activeRegion) ? activeRegion : previousRegion;
        document.querySelector(".stats").style.display = "none";
        document.querySelector(".heading-row .subtitle").textContent = isDaFeed
          ? "Explore official DA market observations and evaluate forecasts for matching commodities."
          : "Explore your uploaded price history and evaluate forecasts for matching items and regions.";
        document.getElementById("data-mode-badge").lastChild.textContent = isDaFeed ? "Official DA data" : "Uploaded history";
        document.querySelector(".dashboard-grid .panel-title").textContent = isDaFeed ? "DA price history" : "Uploaded price history";
        document.querySelector(".dashboard-grid .panel-subtitle").textContent = isDaFeed
          ? "Daily averages of available NCR market observations"
          : "Historical observations for the selected CSV item and region";
        document.querySelector(".table-header .panel-title").textContent = isDaFeed ? "Official DA commodity prices" : "Uploaded commodity history";
        document.querySelector(".table-header .panel-subtitle").textContent =
          isDaFeed
            ? `Daily unweighted average across reporting NCR markets · ${daFeedReportCount} DA reports loaded.`
            : `${uploadedSource} · latest price and unique-date count grouped by commodity and region.`;
        (isDaFeed
          ? ["Commodity", "Market area", "Latest avg. (PHP)", "Latest report", "Report dates", "Unit"]
          : ["Commodity", "Region", "Latest price (PHP)", "Latest date", "Unique dates", "Unit"]
        ).forEach((label, index) => {
          document.querySelectorAll(".table-panel thead th")[index].textContent = label;
        });
        document.querySelector("#forecast .panel-title").textContent = isDaFeed ? "7-day model outlook" : "7-day model forecast";
        document.querySelector("#forecast .confidence").textContent = isDaFeed ? "DA HISTORY" : "CSV MODEL";
        document.getElementById("model-title").textContent = isDaFeed ? "DA market history model" : "Uploaded history model";
        document.querySelector(".model-lab-intro").textContent = isDaFeed
          ? "Use the latest DA observations for a selected commodity and market area. Forecasts require at least 14 report dates."
          : "Choose an item and region exactly as they appear in your CSV. Forecasts require at least 14 unique dates for that same series.";
        document.querySelector(".model-note").textContent = isDaFeed
          ? "The DA daily report supplies prices for individual NCR markets. This dashboard averages the available market observations for each commodity and date; market counts can vary. The baseline uses the latest 90 days, with a chronological 80/20 holdout. Forecasts are experimental estimates, not DA forecasts."
          : "Uploaded history is used only for the model. Duplicate rows on a date are averaged; at least 14 unique dates are required for the selected item and region. One-date price guides are shown separately as snapshots.";
        document.querySelector(".disclaimer").textContent = isDaFeed
          ? "Official DA Agribusiness and Marketing Assistance Service observations, synchronized daily from published reports. Prices shown for Metro Manila are unweighted averages of available reporting NCR markets, not real-time quotes; model forecasts are experimental."
          : "Uploaded CSV history powers the model; dashboard price summaries are hidden because they are demo values, not the uploaded observations or a live DA feed.";
        document.querySelector(".date-control span").textContent = isDaFeed ? "Market area" : "CSV region";
        historyOptionsConfigured = false;
        configureHistoryOptions();
      } else {
        historyModeIsDaFeed = false;
        document.querySelector(".stats").style.display = "";
        document.querySelector(".heading-row .subtitle").textContent = defaultUi.headingSubtitle;
        document.getElementById("data-mode-badge").lastChild.textContent = defaultUi.badgeText;
        document.querySelector(".dashboard-grid .panel-title").textContent = defaultUi.chartTitle;
        document.querySelector(".dashboard-grid .panel-subtitle").textContent = defaultUi.chartSubtitle;
        document.querySelector("#forecast .panel-title").textContent = defaultUi.forecastTitle;
        document.querySelector("#forecast .confidence").textContent = defaultUi.confidence;
        document.getElementById("model-title").textContent = defaultUi.modelTitle;
        document.querySelector(".model-lab-intro").textContent = defaultUi.modelIntro;
        document.querySelector(".model-note").textContent = defaultUi.modelDisclaimer;
        document.querySelector(".disclaimer").textContent = defaultUi.disclaimer;
        document.querySelector(".table-header .panel-title").textContent = defaultUi.tableTitle;
        document.querySelector(".table-header .panel-subtitle").textContent = defaultUi.tableSubtitle;
        document.querySelectorAll(".table-panel thead th").forEach((cell, index) => { cell.textContent = defaultUi.tableHeaders[index]; });
        commoditySelect.innerHTML = defaultCommodityOptions;
        regionSelect.innerHTML = defaultRegionOptions;
        activeCommodity = previousCommodity;
        activeRegion = previousRegion;
        commoditySelect.value = activeCommodity;
        regionSelect.value = activeRegion;
        document.querySelector(".date-control span").textContent = "Market area";
        regionSelect.setAttribute("aria-label", "Market area");
        document.querySelector(".date-control").style.display = "";
        historyOptionsConfigured = false;
      }
    }

    function normalizeCommodityName(name) {
      return name.toLowerCase().replace(/\([^)]*\)/g, " ").replace(/[^a-z0-9]/g, "");
    }

    function configureHistoryOptions() {
      const commodities = Array.from(new Set(uploadedRecords.map(record => record.commodity)));
      const preferredCommodity = commodities.includes(activeCommodity) ? activeCommodity : previousCommodity;
      const normalizedPreferred = normalizeCommodityName(preferredCommodity);
      const riceAlias = preferredCommodity === "Rice" ? commodities.find(name => name.toLowerCase() === "regular rice") : null;
      let selectedCommodity = commodities.find(name => name.toLowerCase() === preferredCommodity.toLowerCase()) ||
        commodities.find(name => normalizeCommodityName(name) === normalizedPreferred) ||
        riceAlias;
      if (!selectedCommodity) {
        selectedCommodity = commodities.reduce((best, name) =>
          uploadedRecords.filter(record => record.commodity === name).length >
          uploadedRecords.filter(record => record.commodity === best).length ? name : best, commodities[0]);
      }

      commoditySelect.replaceChildren();
      commodities.forEach(name => {
        const option = document.createElement("option");
        option.value = name;
        option.textContent = name;
        commoditySelect.appendChild(option);
      });
      commoditySelect.value = selectedCommodity;
      activeCommodity = selectedCommodity;

      if (csvHasRegion) {
        regionSelect.setAttribute("aria-label", isDaFeed ? "Market area" : "CSV region");
        const regions = Array.from(new Set(uploadedRecords
          .filter(record => record.commodity === selectedCommodity)
          .map(record => record.region || "")));
        const preferredRegion = regions.includes(activeRegion) ? activeRegion : previousRegion;
        const selectedRegion = regions.includes(preferredRegion) ? preferredRegion : regions[0];
        regionSelect.replaceChildren();
        regions.forEach(region => {
          const option = document.createElement("option");
          option.value = region;
          option.textContent = region || "Unspecified region";
          regionSelect.appendChild(option);
        });
        regionSelect.value = selectedRegion;
        activeRegion = selectedRegion;
        document.querySelector(".date-control").style.display = "";
      } else {
        regionSelect.setAttribute("aria-label", "Market area");
        activeRegion = previousRegion;
        document.querySelector(".date-control").style.display = "none";
      }
      historyOptionsConfigured = true;
    }

    function getSelectedModelItem() {
      const demoItem = baseItems.find(entry => entry.name === activeCommodity);
      if (demoItem) return demoItem;
      const record = uploadedRecords && uploadedRecords.find(entry => entry.commodity.toLowerCase() === activeCommodity.toLowerCase());
      return record
        ? { name: record.commodity, unit: record.unit || "unit" }
        : { name: activeCommodity, unit: "unit" };
    }

    function getModelRegionLabel() {
      if (uploadedRecords && !csvHasRegion) return "region not specified";
      return regionSelect.value || "Unspecified region";
    }

    function configureSnapshotOptions() {
      const groups = new Map();
      commoditySelect.replaceChildren();
      uploadedRecords.forEach((record, index) => {
        const category = record.category || "Uncategorized";
        let group = groups.get(category);
        if (!group) {
          group = document.createElement("optgroup");
          group.label = category;
          groups.set(category, group);
          commoditySelect.appendChild(group);
        }
        const option = document.createElement("option");
        option.value = String(index);
        option.textContent = record.commodity;
        group.appendChild(option);
      });
      const preferredName = preferredSnapshotName || (baseItems.find(item => item.name === previousCommodity) || baseItems[0]).name;
      const exactIndex = uploadedRecords.findIndex(record => record.commodity.toLowerCase() === preferredName.toLowerCase());
      const normalizedIndex = uploadedRecords.findIndex(record => normalizeCommodityName(record.commodity) === normalizeCommodityName(preferredName));
      const selectedIndex = exactIndex >= 0 ? exactIndex : normalizedIndex >= 0 ? normalizedIndex : 0;
      commoditySelect.value = String(selectedIndex);
      activeCommodity = commoditySelect.value;
      preferredSnapshotName = uploadedRecords[selectedIndex].commodity;
    }

    function getSelectedSnapshotRecord() {
      const index = Number(commoditySelect.value);
      return Number.isInteger(index) && uploadedRecords && uploadedRecords[index] ? uploadedRecords[index] : null;
    }

    function renderSnapshotTable() {
      const query = document.getElementById("search-input").value.trim().toLowerCase();
      const visible = uploadedRecords.filter(record =>
        `${record.commodity} ${record.category} ${record.unit}`.toLowerCase().includes(query)
      );
      rows.replaceChildren();
      visible.forEach(record => {
        const row = document.createElement("tr");
        [
          record.commodity,
          record.category || "—",
          record.unit || "—",
          Number.isFinite(record.priceLow) ? currency(record.priceLow) : "—",
          Number.isFinite(record.priceHigh) ? currency(record.priceHigh) : "—",
          currency(record.price)
        ].forEach(value => {
          const cell = document.createElement("td");
          cell.textContent = value;
          row.appendChild(cell);
        });
        rows.appendChild(row);
      });
      if (!visible.length) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 6;
        cell.textContent = "No guide items match your search.";
        cell.style.cssText = "padding:24px;text-align:center;color:#849088";
        row.appendChild(cell);
        rows.appendChild(row);
      }
      document.getElementById("table-count").textContent = `Showing ${visible.length} of ${uploadedRecords.length} guide items`;
    }

    function getHistorySeriesSummaries() {
      const series = new Map();
      uploadedRecords.forEach(record => {
        const region = record.region || "";
        const key = JSON.stringify([record.commodity.toLowerCase(), region.toLowerCase()]);
        let group = series.get(key);
        if (!group) {
          group = { commodity: record.commodity, region, unit: record.unit || "", days: new Map() };
          series.set(key, group);
        }
        const keyForDate = dateKey(record.date);
        const entry = group.days.get(keyForDate) || { date: record.date, total: 0, count: 0 };
        entry.total += record.price;
        entry.count++;
        group.days.set(keyForDate, entry);
      });
      const summaries = Array.from(series.values()).map(group => {
        const days = Array.from(group.days.values())
          .map(day => ({ date: day.date, price: day.total / day.count }))
          .sort((first, second) => first.date - second.date);
        return { ...group, days, latest: days[days.length - 1] };
      }).sort((first, second) =>
        first.commodity.localeCompare(second.commodity) || first.region.localeCompare(second.region)
      );
      return summaries;
    }

    function renderHistoryTable() {
      const query = document.getElementById("search-input").value.trim().toLowerCase();
      const summaries = getHistorySeriesSummaries();
      const visible = summaries.filter(group =>
        `${group.commodity} ${group.region} ${group.unit}`.toLowerCase().includes(query)
      );
      rows.replaceChildren();
      visible.forEach(group => {
        const row = document.createElement("tr");
        [
          group.commodity,
          group.region || "—",
          currency(group.latest.price),
          formatGuideDate(group.latest.date),
          String(group.days.length),
          group.unit || "—"
        ].forEach(value => {
          const cell = document.createElement("td");
          cell.textContent = value;
          row.appendChild(cell);
        });
        rows.appendChild(row);
      });
      if (!visible.length) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 6;
        cell.textContent = isDaFeed
          ? "No DA commodity series match your search."
          : "No uploaded commodity series match your search.";
        cell.style.cssText = "padding:24px;text-align:center;color:#849088";
        row.appendChild(cell);
        rows.appendChild(row);
      }
      document.getElementById("table-count").textContent =
        `Showing ${visible.length} of ${summaries.length} commodity/region series`;
    }

    function drawPriceGuideChart(record) {
      const svg = document.getElementById("price-chart");
      svg.replaceChildren();
      svg.setAttribute("aria-label", `Published price range for ${record.commodity}`);
      const width = 640, height = 230, left = 55, right = 18, top = 27, bottom = 35;
      const hasRange = Number.isFinite(record.priceLow) && Number.isFinite(record.priceHigh);
      const low = hasRange ? record.priceLow : record.price;
      const high = hasRange ? record.priceHigh : record.price;
      const spread = Math.max(high - low, record.price * .08, .5);
      const min = Math.max(0, low - spread * .5);
      const max = high + spread * .5;
      const x = value => left + (value - min) * (width - left - right) / (max - min);
      for (let index = 0; index < 5; index++) {
        const value = min + (max - min) * index / 4;
        const xx = x(value);
        svgNode("line", { x1: xx, y1: top, x2: xx, y2: height - bottom, stroke: "#edf1ed", "stroke-width": 1 }, svg);
        const label = svgNode("text", { x: xx, y: height - 12, fill: "#829087", "font-size": 10, "text-anchor": "middle", "font-family": "system-ui" }, svg);
        label.textContent = `₱${value.toFixed(0)}`;
      }
      const title = svgNode("text", { x: left, y: top - 8, fill: "#526258", "font-size": 11, "font-weight": 650, "font-family": "system-ui" }, svg);
      title.textContent = `${record.commodity} · ${record.category || "Price guide"}`;
      if (hasRange) {
        svgNode("rect", {
          x: x(low),
          y: 101,
          width: Math.max(2, x(high) - x(low)),
          height: 18,
          rx: 9,
          fill: "#dce9df"
        }, svg);
      }
      svgNode("circle", { cx: x(record.price), cy: 110, r: 6, fill: "#d3ec77", stroke: "#176340", "stroke-width": 2 }, svg);
      if (hasRange) {
        const lowLabel = svgNode("text", { x: x(low), y: 145, fill: "#526258", "font-size": 10, "text-anchor": "middle", "font-family": "system-ui" }, svg);
        lowLabel.textContent = `Low ${currency(low)}`;
        const middleLabel = svgNode("text", { x: x(record.price), y: 166, fill: "#176340", "font-size": 11, "font-weight": 700, "text-anchor": "middle", "font-family": "system-ui" }, svg);
        middleLabel.textContent = `Midpoint ${currency(record.price)}`;
        const highLabel = svgNode("text", { x: x(high), y: 145, fill: "#526258", "font-size": 10, "text-anchor": "middle", "font-family": "system-ui" }, svg);
        highLabel.textContent = `High ${currency(high)}`;
      } else {
        const priceLabel = svgNode("text", { x: x(record.price), y: 145, fill: "#176340", "font-size": 11, "font-weight": 700, "text-anchor": "middle", "font-family": "system-ui" }, svg);
        priceLabel.textContent = `Published price ${currency(record.price)}`;
      }
      ["chart-date-0", "chart-date-1", "chart-date-2", "chart-date-3", "chart-date-4", "chart-date-5"].forEach((id, index) => {
        document.getElementById(id).textContent = index === 0 ? formatGuideDate(record.date) : "";
      });
    }

    function renderSnapshot() {
      setSnapshotMode(true);
      configureSnapshotOptions();
      const record = getSelectedSnapshotRecord();
      if (!record) return;
      renderForecastSubtitle(record.commodity, record.category, true);
      document.getElementById("forecast-unit").textContent = record.unit || "unit";
      document.getElementById("range-unit").textContent = `/ ${record.unit || "unit"}`;
      document.getElementById("forecast-price").textContent = currency(record.price);
      const hasRange = Number.isFinite(record.priceLow) && Number.isFinite(record.priceHigh);
      const legend = document.querySelectorAll(".chart-legend .legend-item");
      legend[0].lastChild.textContent = hasRange ? "Published range" : "Published price";
      legend[1].lastChild.textContent = hasRange ? "Midpoint" : "Published price";
      document.getElementById("forecast-label").textContent = hasRange ? "Published price midpoint" : "Published price";
      document.getElementById("forecast-change").textContent = hasRange
        ? `${currency(record.priceLow)} – ${currency(record.priceHigh)} published range`
        : "No low/high range supplied in this CSV";
      document.querySelector("#forecast .forecast-bottom div:first-child span").textContent = "Guide date";
      document.getElementById("current-price").textContent = formatGuideDate(record.date);
      document.querySelector("#forecast .forecast-bottom div:nth-child(2) span").textContent = hasRange ? "Published range" : "Range";
      document.getElementById("expected-range").textContent = hasRange
        ? `${currency(record.priceLow)} – ${currency(record.priceHigh)}`
        : "Not provided";
      document.getElementById("model-message").classList.remove("error");
      document.getElementById("model-message").textContent =
        `Uploaded ${uploadedSource} · ${uploadedRecords.length} guide items · ${formatGuideDate(record.date)} · ${skippedCsvRows} invalid CSV rows skipped. This is a one-date snapshot, not historical data for a forecast.`;
      renderSnapshotTable();
      drawPriceGuideChart(record);
    }

    function renderModelLab(run, item) {
      const message = document.getElementById("model-message");
      message.classList.remove("error");
      document.getElementById("model-series-label").textContent = `${item.name} · ${getModelRegionLabel()} · day-7 estimate`;
      if (!run || run.error) {
        const error = run ? run.error : "Model could not run for the selected observations.";
        message.textContent = error;
        message.classList.add("error");
        ["metric-mae", "metric-rmse", "metric-mape", "observation-count", "train-count", "test-count"].forEach(id => {
          document.getElementById(id).textContent = "—";
        });
        document.getElementById("model-prediction").innerHTML = `— <small>/ ${item.unit}</small>`;
        document.getElementById("model-range").textContent = "Expected range: unavailable";
        return;
      }
      const low = Math.max(0, run.forecast[6].price - 1.96 * run.rmse);
      const high = run.forecast[6].price + 1.96 * run.rmse;
      message.textContent = isDaFeed
        ? `${run.source} · ${run.history.length} valid daily observations from ${daFeedReportCount} DA reports · chronological 80/20 train/test split.`
        : `${run.source} · ${run.history.length} valid daily observations · ${skippedCsvRows} invalid CSV rows skipped · chronological 80/20 train/test split.`;
      document.getElementById("metric-mae").textContent = currency(run.mae);
      document.getElementById("metric-rmse").textContent = currency(run.rmse);
      document.getElementById("metric-mape").textContent = `${run.mape.toFixed(2)}%`;
      document.getElementById("observation-count").textContent = run.history.length;
      document.getElementById("train-count").textContent = run.trainCount;
      document.getElementById("test-count").textContent = run.testCount;
      document.getElementById("model-prediction").innerHTML = `${currency(run.forecast[6].price)} <small>/ ${item.unit}</small>`;
      document.getElementById("model-range").textContent = `Approx. error range: ${currency(low)} – ${currency(high)} / ${item.unit} (±1.96 × holdout RMSE)`;
    }

    function renderSummary() {
      const upCount = baseItems.filter(item => pct(item, activeRegion) > .3).length;
      const meanWeeklyChange = baseItems.reduce((sum, item) => sum + item.change + regionMoves[activeRegion] * .4, 0) / baseItems.length;
      const weeklyChange = document.getElementById("weekly-change");
      weeklyChange.textContent = `${meanWeeklyChange >= 0 ? "↑" : "↓"} ${Math.abs(meanWeeklyChange).toFixed(1)}%`;
      weeklyChange.className = `trend ${meanWeeklyChange >= 0 ? "up" : "down"}`;
      document.getElementById("rising-count").innerHTML = `${String(upCount).padStart(2, "0")} <span class="stat-unit">commodities</span>`;
      document.querySelectorAll(".region-name").forEach(el => { el.textContent = activeRegion; });
    }

    function renderForecast() {
      if (uploadedIsSnapshot) {
        setHistoryMode(false);
        renderSnapshot();
        return;
      }
      const wasSnapshot = snapshotViewActive;
      const wasHistory = historyViewActive;
      setSnapshotMode(false);
      if (wasSnapshot) {
        document.getElementById("search-input").value = "";
        renderSummary();
        renderTable();
      }
      if (uploadedRecords) {
        setHistoryMode(true);
        if (!historyOptionsConfigured) configureHistoryOptions();
      } else {
        setHistoryMode(false);
      }
      const item = getSelectedModelItem();
      renderForecastSubtitle(item.name, getModelRegionLabel(), false);
      if (uploadedRecords || wasHistory) renderTable();
      document.getElementById("outlook-value").textContent = "—";
      document.getElementById("outlook-value").className = "trend";
      let run;
      try {
        run = window.PriceForecast.getModelRun(item, activeRegion, {
          uploadedRecords, csvHasRegion, uploadedSource, dateKey, baseItems, price, pct, isDaFeed
        });
      } catch (error) {
        run = { error: `Model failed: ${error.message}` };
      }
      renderModelLab(run, item);
      document.getElementById("forecast-commodity").textContent = item.name;
      document.getElementById("forecast-unit").textContent = item.unit;
      document.getElementById("range-unit").textContent = `/ ${item.unit}`;
      const change = document.getElementById("forecast-change");
      if (!run || run.error) {
        document.getElementById("forecast-label").textContent = "Model forecast unavailable";
        document.getElementById("forecast-price").textContent = "—";
        document.getElementById("current-price").textContent = "—";
        document.getElementById("expected-range").textContent = "—";
        change.textContent = run && run.history
          ? `Only ${run.history.length} matching daily observation${run.history.length === 1 ? "" : "s"}`
          : "No matching observations for this item and region";
        drawChart(run, item);
        return;
      }
      const current = run.history[run.history.length - 1].price;
      const predicted = run.forecast[6].price;
      const move = (predicted / current - 1) * 100;
      const outlook = document.getElementById("outlook-value");
      outlook.textContent = `${move >= 0 ? "↑" : "↓"} ${Math.abs(move).toFixed(1)}%`;
      outlook.className = `trend ${move >= 0 ? "up" : "down"}`;
      const low = Math.max(0, predicted - 1.96 * run.rmse);
      const high = predicted + 1.96 * run.rmse;
      const forecastDate = new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric" }).format(run.forecast[6].date);
      document.getElementById("forecast-label").textContent = `Model estimate on ${forecastDate}`;
      document.getElementById("forecast-price").textContent = currency(predicted);
      document.getElementById("current-price").textContent = `${currency(current)} / ${item.unit}`;
      document.getElementById("expected-range").textContent = `${currency(low)} – ${currency(high)}`;
      change.classList.toggle("down", move < 0);
      change.innerHTML = `${move >= 0 ? "↑" : "↓"} ${Math.abs(move).toFixed(1)}% <span>from current price</span>`;
      drawChart(run, item);
    }

    function svgNode(tag, attrs, parent) {
      const node = document.createElementNS(svgNS, tag);
      Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
      parent.appendChild(node);
      return node;
    }

    function drawChart(run, item) {
      const svg = document.getElementById("price-chart");
      svg.replaceChildren();
      if (!run || run.error) {
        document.querySelectorAll(".chart-foot span").forEach(label => { label.textContent = "—"; });
        const label = svgNode("text", { x: 320, y: 112, fill: "#829087", "font-size": 12, "text-anchor": "middle", "font-family": "system-ui" }, svg);
        label.textContent = run && run.history
          ? `${run.history.length} matching observation${run.history.length === 1 ? "" : "s"}; 14 required to forecast.`
          : "No matching history available to plot.";
        return;
      }
      const width = 640, height = 230, left = 43, right = 12, top = 14, bottom = 23;
      const observations = run.history.slice(-12);
      const values = observations.map(point => point.price);
      const current = values[values.length - 1];
      const predicted = run.forecast[6].price;
      const allValues = [...values, ...run.forecast.map(point => point.price)];
      const min = Math.min(...allValues) * .94, max = Math.max(...allValues) * 1.05;
      const x = index => left + index * (width - left - right) / (values.length + 6);
      const y = value => top + (max - value) * (height - top - bottom) / (max - min);
      for (let i = 0; i < 4; i++) {
        const yy = top + i * (height - top - bottom) / 3;
        svgNode("line", { x1: left, y1: yy, x2: width - right, y2: yy, stroke: "#edf1ed", "stroke-width": 1 }, svg);
        const label = svgNode("text", { x: 0, y: yy + 3, fill: "#98a39b", "font-size": 9, "font-family": "system-ui" }, svg);
        label.textContent = `₱${(max - i * (max - min) / 3).toFixed(0)}`;
      }
      const observedPath = values.map((value, index) => `${index ? "L" : "M"} ${x(index)} ${y(value)}`).join(" ");
      const areaPath = `${observedPath} L ${x(values.length - 1)} ${height - bottom} L ${x(0)} ${height - bottom} Z`;
      svgNode("path", { d: areaPath, fill: "url(#chart-fill)" }, svg);
      const defs = svgNode("defs", {}, svg);
      const gradient = svgNode("linearGradient", { id: "chart-fill", x1: "0", x2: "0", y1: "0", y2: "1" }, defs);
      svgNode("stop", { offset: "0%", "stop-color": "#4b9169", "stop-opacity": ".17" }, gradient);
      svgNode("stop", { offset: "100%", "stop-color": "#4b9169", "stop-opacity": "0" }, gradient);
      svgNode("path", { d: observedPath, fill: "none", stroke: "#25734d", "stroke-width": 2.5, "stroke-linecap": "round", "stroke-linejoin": "round" }, svg);
      const forecastPath = `M ${x(values.length - 1)} ${y(current)} ${run.forecast.map((point, index) => `L ${x(values.length + index)} ${y(point.price)}`).join(" ")}`;
      svgNode("path", { d: forecastPath, fill: "none", stroke: "#96ad9c", "stroke-width": 2.2, "stroke-dasharray": "5 5", "stroke-linecap": "round" }, svg);
      values.forEach((value, index) => {
        if (index === values.length - 1) svgNode("circle", { cx: x(index), cy: y(value), r: 4, fill: "white", stroke: "#25734d", "stroke-width": 2 }, svg);
      });
      svgNode("circle", { cx: x(values.length + 6), cy: y(predicted), r: 4, fill: "#d3ec77", stroke: "#176340", "stroke-width": 2 }, svg);
      const divider = x(values.length - 1) + (x(values.length) - x(values.length - 1)) * .5;
      svgNode("line", { x1: divider, y1: top, x2: divider, y2: height - bottom, stroke: "#dce6de", "stroke-width": 1, "stroke-dasharray": "3 4" }, svg);
      const endLabel = svgNode("text", { x: width - right, y: Math.max(top + 10, y(predicted) - 8), fill: "#176340", "font-size": 10, "font-weight": 700, "text-anchor": "end", "font-family": "system-ui" }, svg);
      endLabel.textContent = currency(predicted);
      const chartLabels = [0, 2, 4, 6, 8, 11];
      chartLabels.forEach((pointIndex, index) => {
        const date = observations[Math.min(pointIndex, observations.length - 1)].date;
        document.getElementById(`chart-date-${index}`).textContent = new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric" }).format(date);
      });
      document.getElementById("chart-date-5").textContent = `${new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric" }).format(run.forecast[6].date)} forecast`;
    }

    function renderTable() {
      if (uploadedIsSnapshot) {
        renderSnapshotTable();
        return;
      }
      if (uploadedRecords && historyViewActive) {
        renderHistoryTable();
        return;
      }
      const query = document.getElementById("search-input").value.trim().toLowerCase();
      const visible = baseItems.filter(item => `${item.name} ${item.label}`.toLowerCase().includes(query));
      rows.innerHTML = visible.map(item => {
        const today = price(item, activeRegion);
        const move = item.change + regionMoves[activeRegion] * .4;
        const previous = today / (1 + move / 100);
        const forecast = today * (1 + pct(item, activeRegion) / 100);
        const direction = move > .25 ? "up" : move < -.25 ? "down" : "stable";
        const signal = pct(item, activeRegion) > .6 ? "rising" : pct(item, activeRegion) < -.6 ? "falling" : "stable";
        const arrow = direction === "up" ? "↑" : direction === "down" ? "↓" : "→";
        return `<tr>
          <td><div class="commodity-cell"><span class="food-icon">${item.icon}</span><span>${item.name}<span class="commodity-sub">${item.label.split("·")[1].trim()}</span></span></div></td>
          <td>${currency(today)} <span class="commodity-sub">per ${item.unit}</span></td>
          <td>${currency(previous)}</td>
          <td><span class="movement ${direction}">${arrow} ${Math.abs(move).toFixed(1)}%</span></td>
          <td><span class="signal ${signal}">${signal === "rising" ? "Likely up" : signal === "falling" ? "Likely down" : "Mostly steady"}</span></td>
          <td><strong>${currency(forecast)}</strong> <span class="commodity-sub">/ ${item.unit}</span></td>
        </tr>`;
      }).join("");
      document.getElementById("table-count").textContent = query ? `Showing ${visible.length} of ${baseItems.length} commodities` : `Showing ${baseItems.length} of ${baseItems.length} commodities`;
      if (!visible.length) rows.innerHTML = '<tr><td colspan="6" style="padding:24px;text-align:center;color:#849088">No commodities match your search.</td></tr>';
    }

    regionSelect.addEventListener("change", () => {
      activeRegion = regionSelect.value;
      if (historyViewActive) {
        renderForecast();
        return;
      }
      renderSummary();
      renderForecast();
      renderTable();
    });
    commoditySelect.addEventListener("change", () => {
      activeCommodity = commoditySelect.value;
      if (uploadedIsSnapshot) {
        const selected = getSelectedSnapshotRecord();
        preferredSnapshotName = selected ? selected.commodity : "";
      }
      if (historyViewActive && csvHasRegion) configureHistoryOptions();
      renderForecast();
    });
    document.getElementById("search-input").addEventListener("input", renderTable);
    document.getElementById("export-button").addEventListener("click", () => {
      let header;
      let lines;
      let filename;
      if (uploadedIsSnapshot) {
        header = ["date", "commodity", "price", "unit", "price_low", "price_high", "category", "source"];
        lines = uploadedRecords.map(record => [
          dateKey(record.date), record.commodity, record.price.toFixed(2), record.unit,
          Number.isFinite(record.priceLow) ? record.priceLow.toFixed(2) : "",
          Number.isFinite(record.priceHigh) ? record.priceHigh.toFixed(2) : "",
          record.category, record.source
        ]);
        filename = "price-guide-snapshot.csv";
      } else if (uploadedRecords && historyViewActive) {
        if (isDaFeed) {
          header = ["date", "commodity", "market_area", "daily_average_php", "unit", "markets_reported"];
          lines = uploadedRecords.map(record => [
            dateKey(record.date), record.commodity, record.region, record.price.toFixed(2),
            record.unit, record.marketCount
          ]);
          filename = "da-market-price-history.csv";
        } else {
          header = ["Commodity", "Region", "Latest price (PHP)", "Latest date", "Unique dates", "Unit"];
          lines = getHistorySeriesSummaries().map(group => [
            group.commodity, group.region, group.latest.price.toFixed(2),
            dateKey(group.latest.date), group.days.length, group.unit
          ]);
          filename = "uploaded-commodity-history.csv";
        }
      } else {
        header = ["Commodity", "Market area", "Unit", "Current average (PHP per unit)", "Weekly change (%)", "7-day forecast (PHP per unit)"];
        lines = baseItems.map(item => [
          item.name, activeRegion, item.unit, price(item, activeRegion).toFixed(2),
          (item.change + regionMoves[activeRegion] * .4).toFixed(1),
          (price(item, activeRegion) * (1 + pct(item, activeRegion) / 100)).toFixed(2)
        ]);
        filename = `presyo-${activeRegion.toLowerCase().replace(/\s+/g, "-")}-outlook.csv`;
      }
      const csv = [header, ...lines].map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(",")).join("\r\n");
      const link = document.createElement("a");
      const objectUrl = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      link.href = objectUrl;
      link.download = nextExportFilename(filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    });
    document.getElementById("csv-file").addEventListener("change", async event => {
      const file = event.target.files[0];
      if (!file) return;
      const message = document.getElementById("model-message");
      try {
        if (file.size > 10 * 1024 * 1024) throw new Error("CSV file must be 10 MB or smaller.");
        const parsed = parseCsv(await file.text());
        const selected = getSelectedSnapshotRecord();
        preferredSnapshotName = snapshotViewActive && selected ? selected.commodity : "";
        uploadedRecords = parsed.records;
        dataSelectionChanged = true;
        isDaFeed = false;
        document.getElementById("da-feed-status").classList.remove("error");
        document.getElementById("da-feed-message").textContent =
          `Showing uploaded CSV "${file.name}". Reload the page to return to the DA feed.`;
        uploadedSource = file.name;
        skippedCsvRows = parsed.skipped;
        csvHasRegion = parsed.hasRegion;
        uploadedIsSnapshot = parsed.isSnapshot;
        historyOptionsConfigured = false;
        renderForecast();
      } catch (error) {
        message.textContent = `Could not load CSV: ${error.message}`;
        message.classList.add("error");
      } finally {
        event.target.value = "";
      }
    });
    document.getElementById("train-button").addEventListener("click", renderForecast);
    document.getElementById("demo-button").addEventListener("click", () => {
      dataSelectionChanged = true;
      isDaFeed = false;
      uploadedRecords = null;
      uploadedSource = "";
      skippedCsvRows = 0;
      csvHasRegion = false;
      uploadedIsSnapshot = false;
      preferredSnapshotName = "";
      historyOptionsConfigured = false;
      activeCommodity = baseItems[0].name;
      previousCommodity = activeCommodity;
      document.getElementById("da-feed-status").classList.remove("error");
      document.getElementById("da-feed-message").textContent =
        "Illustrative demo data selected. Reload the page to return to the DA feed.";
      document.getElementById("da-report-link").hidden = true;
      renderForecast();
    });
    document.getElementById("template-button").addEventListener("click", () => {
      const template = "date,commodity,price,region\r\n";
      const objectUrl = URL.createObjectURL(new Blob([template], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = "presyo-history-template.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    });
    const navLinks = Array.from(document.querySelectorAll(".nav a[href^='#']"));
    function showView(hash) {
      const selectedLink = navLinks.find(link => link.hash === hash) || navLinks.find(link => link.hash === "#overview");
      const activeHash = selectedLink.hash;
      const isOverview = activeHash === "#overview";
      const isPriceTrends = activeHash === "#price-trends";
      const isCommodities = activeHash === "#prices";
      const isMarketOutlook = activeHash === "#forecast";
      const isDataScience = activeHash === "#model-lab";
      navLinks.forEach(link => {
        const isActive = link.hash === activeHash;
        link.classList.toggle("active", isActive);
        if (isActive) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
      });
      document.querySelector(".crumb strong").textContent = selectedLink.textContent.trim();
      document.querySelector(".heading-row h1").textContent = isOverview ? "Price outlook" : selectedLink.textContent.trim();
      document.querySelector(".stats").classList.toggle("nav-view-hidden", !isOverview);
      document.querySelector(".dashboard-grid").classList.toggle("nav-view-hidden", !(isOverview || isPriceTrends || isMarketOutlook));
      document.querySelector(".dashboard-grid").classList.toggle("single-view", isPriceTrends || isMarketOutlook);
      document.getElementById("price-trend-panel").classList.toggle("nav-view-hidden", !(isOverview || isPriceTrends));
      document.getElementById("forecast").classList.toggle("nav-view-hidden", !(isOverview || isMarketOutlook));
      document.querySelector(".table-panel").classList.toggle("nav-view-hidden", !(isOverview || isCommodities));
      document.getElementById("model-lab").classList.toggle("nav-view-hidden", !(isOverview || isDataScience));
      document.querySelector(".disclaimer").classList.toggle("nav-view-hidden", !isOverview);
    }
    navLinks.forEach(link => link.addEventListener("click", event => {
      event.preventDefault();
      if (window.location.hash !== link.hash) window.history.pushState(null, "", link.hash);
      showView(link.hash);
    }));
    window.addEventListener("popstate", () => showView(window.location.hash));
    window.addEventListener("hashchange", () => showView(window.location.hash));
    showView(window.location.hash || "#overview");
    renderSummary();
    renderForecast();
    renderTable();

    async function loadDaFeed() {
      const message = document.getElementById("da-feed-message");
      const status = document.getElementById("da-feed-status");
      const badge = document.getElementById("data-mode-badge");
      try {
        const response = await fetch(`data/da-live-feed.json?v=${Date.now()}`, { cache: "no-store" });
        if (!response.ok) throw new Error(`feed request returned HTTP ${response.status}`);
        const feed = await response.json();
        if (feed.schema_version !== 1 || !Array.isArray(feed.records) ||
            !Array.isArray(feed.reports) || !feed.records.length ||
            !/^https:\/\/www\.da\.gov\.ph\/wp-content\/uploads\//.test(feed.source_url)) {
          throw new Error("the DA feed file has an invalid format or source URL");
        }
        const latestReportDate = new Date(`${feed.source_date}T00:00:00`);
        const syncDate = new Date(feed.updated_at);
        if (!Number.isFinite(latestReportDate.getTime()) || !Number.isFinite(syncDate.getTime())) {
          throw new Error("the DA feed has an invalid report date or synchronization timestamp");
        }
        const latestDate = formatGuideDate(latestReportDate);
        const syncTime = new Intl.DateTimeFormat("en-PH", {
          dateStyle: "medium",
          timeStyle: "short"
        }).format(syncDate);
        const records = feed.records.map(record => {
          const date = new Date(`${record.date}T00:00:00`);
          const priceValue = Number(record.price);
          if (!record.commodity || !record.region || !record.unit ||
              !Number.isFinite(date.getTime()) || !Number.isFinite(priceValue) || priceValue <= 0) {
            throw new Error("the DA feed contains an invalid price observation");
          }
          return {
            date,
            commodity: String(record.commodity),
            price: priceValue,
            priceLow: null,
            priceHigh: null,
            unit: String(record.unit),
            category: "DA NCR market average",
            source: feed.source,
            region: String(record.region),
            marketCount: Number(record.market_count) || 0
          };
        });
        if (dataSelectionChanged) return;
        uploadedRecords = records;
        uploadedSource = "official DA reports";
        skippedCsvRows = 0;
        csvHasRegion = true;
        uploadedIsSnapshot = false;
        isDaFeed = true;
        daFeedReportCount = feed.reports.length;
        activeCommodity = "Regular Milled (Local)";
        previousCommodity = activeCommodity;
        activeRegion = "Metro Manila";
        previousRegion = activeRegion;
        historyOptionsConfigured = false;
        badge.lastChild.textContent = "Official DA feed";
        message.textContent = `Latest DA report: ${latestDate} · feed package built ${syncTime} · ${feed.reports.length} reports in history.`;
        const reportLink = document.getElementById("da-report-link");
        reportLink.href = feed.source_url;
        reportLink.hidden = false;
        renderForecast();
      } catch (error) {
        if (dataSelectionChanged) return;
        status.classList.add("error");
        badge.lastChild.textContent = "DA feed unavailable · demo";
        message.textContent = `DA price feed unavailable; showing illustrative demo values. ${error.message}`;
        document.getElementById("da-report-link").hidden = true;
      }
    }

    loadDaFeed();
  