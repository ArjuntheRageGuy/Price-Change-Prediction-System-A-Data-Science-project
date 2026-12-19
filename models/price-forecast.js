(function (global) {
  "use strict";

  function createDemoHistory(item, region, dependencies) {
    const count = 56;
    const lastDate = new Date();
    lastDate.setHours(0, 0, 0, 0);
    const weeklyChange = dependencies.pct(item, region);
    const seed = dependencies.baseItems.indexOf(item) + 1;
    const rawNoise = index => 1 + .012 * Math.sin(index * 1.71 + seed) + .006 * Math.cos(index * .47 + seed * .8);
    const finalNoise = rawNoise(count - 1);
    return Array.from({ length: count }, (_, index) => {
      const daysBefore = count - 1 - index;
      const date = new Date(lastDate.getTime() - daysBefore * 86400000);
      const trend = dependencies.price(item, region) / Math.pow(1 + weeklyChange / 100, daysBefore / 7);
      return { date, price: trend * rawNoise(index) / finalNoise };
    });
  }

  function solveLinearSystem(matrix, target) {
    const size = target.length;
    const rows = matrix.map((row, index) => [...row, target[index]]);
    for (let column = 0; column < size; column++) {
      let pivot = column;
      for (let row = column + 1; row < size; row++) {
        if (Math.abs(rows[row][column]) > Math.abs(rows[pivot][column])) pivot = row;
      }
      if (Math.abs(rows[pivot][column]) < 1e-10) throw new Error("Not enough variation in the dates to fit this model.");
      [rows[column], rows[pivot]] = [rows[pivot], rows[column]];
      const divisor = rows[column][column];
      for (let cell = column; cell <= size; cell++) rows[column][cell] /= divisor;
      for (let row = 0; row < size; row++) {
        if (row === column) continue;
        const factor = rows[row][column];
        for (let cell = column; cell <= size; cell++) rows[row][cell] -= factor * rows[column][cell];
      }
    }
    return rows.map(row => row[size]);
  }

  function modelFeatures(day, timeScale) {
    return [1, day / timeScale, Math.sin(2 * Math.PI * day / 7), Math.cos(2 * Math.PI * day / 7)];
  }

  function fitLogPriceModel(observations, firstDate, timeScale) {
    const size = 4;
    const matrix = Array.from({ length: size }, () => Array(size).fill(0));
    const target = Array(size).fill(0);
    observations.forEach(point => {
      const day = (point.date - firstDate) / 86400000;
      const features = modelFeatures(day, timeScale);
      const logPrice = Math.log(point.price);
      for (let row = 0; row < size; row++) {
        target[row] += features[row] * logPrice;
        for (let column = 0; column < size; column++) matrix[row][column] += features[row] * features[column];
      }
    });
    const coefficients = solveLinearSystem(matrix, target);
    return day => Math.exp(modelFeatures(day, timeScale).reduce((sum, feature, index) => sum + feature * coefficients[index], 0));
  }

  function getModelRun(item, region, dependencies) {
    const { uploadedRecords, csvHasRegion, uploadedSource, dateKey, isDaFeed } = dependencies;
    let history;
    let source;
    if (uploadedRecords) {
      const selectedCommodity = item.name.toLowerCase();
      history = uploadedRecords.filter(record =>
        record.commodity.toLowerCase() === selectedCommodity &&
        (!csvHasRegion || (record.region || "").toLowerCase() === region.toLowerCase())
      );
      source = isDaFeed ? "Official DA market averages" : `Uploaded ${uploadedSource}`;
      if (!history.length) {
        if (csvHasRegion) {
          const matchingCommodity = uploadedRecords.filter(record => record.commodity.toLowerCase() === selectedCommodity);
          if (matchingCommodity.length) {
            const availableRegions = Array.from(new Set(matchingCommodity.map(record => record.region || "Unspecified region")));
            return { error: `No rows match "${item.name}" in "${region || "Unspecified region"}". Available regions for this item: ${availableRegions.join(", ")}.` };
          }
        }
        const availableCommodities = Array.from(new Set(uploadedRecords.map(record => record.commodity)));
        return { error: `No rows match "${item.name}". Available commodities in this CSV: ${availableCommodities.join(", ")}.` };
      }
      const dailyMeans = new Map();
      history.forEach(point => {
        const key = dateKey(point.date);
        const entry = dailyMeans.get(key) || { date: point.date, sum: 0, count: 0 };
        entry.sum += point.price;
        entry.count++;
        dailyMeans.set(key, entry);
      });
      history = Array.from(dailyMeans.values())
        .map(entry => ({ date: entry.date, price: entry.sum / entry.count }))
        .sort((first, second) => first.date - second.date);
    } else {
      history = createDemoHistory(item, region, dependencies);
      source = "Generated demo series (not DA observations)";
    }
    if (history.length < 14) {
      const regionHint = csvHasRegion ? ` in ${region || "Unspecified region"}` : "";
      const sourceHint = uploadedRecords
        ? isDaFeed
          ? ` The feed has ${uploadedRecords.length} valid daily commodity observations, but a forecast needs 14 dates for the same item${csvHasRegion ? " and market area" : ""}.`
          : ` The file has ${uploadedRecords.length} valid rows overall, but a forecast needs 14 dates for the same item${csvHasRegion ? " and region" : ""}.`
        : "";
      return { error: `Need at least 14 unique daily observations for ${item.name}${regionHint}; found ${history.length}.${sourceHint}`, history };
    }
    const splitIndex = Math.floor(history.length * .8);
    const train = history.slice(0, splitIndex);
    const test = history.slice(splitIndex);
    const firstDate = history[0].date;
    const validationScale = Math.max(1, (train[train.length - 1].date - firstDate) / 86400000);
    const validationPredict = fitLogPriceModel(train, firstDate, validationScale);
    const errors = test.map(point => point.price - validationPredict((point.date - firstDate) / 86400000));
    const mae = errors.reduce((sum, error) => sum + Math.abs(error), 0) / errors.length;
    const rmse = Math.sqrt(errors.reduce((sum, error) => sum + error * error, 0) / errors.length);
    const mape = errors.reduce((sum, error, index) => sum + Math.abs(error / test[index].price), 0) / errors.length * 100;
    const timeScale = Math.max(1, (history[history.length - 1].date - firstDate) / 86400000);
    const finalPredict = fitLogPriceModel(history, firstDate, timeScale);
    const lastDate = history[history.length - 1].date;
    const forecast = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(lastDate.getTime() + (index + 1) * 86400000);
      const day = (date - firstDate) / 86400000;
      return { date, price: finalPredict(day) };
    });
    return { history, trainCount: train.length, testCount: test.length, mae, rmse, mape, forecast, source };
  }

  global.PriceForecast = Object.freeze({ getModelRun });
})(window);
