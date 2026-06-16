module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    // Lets Drizzle's generated migrations bundle the raw .sql files at build time.
    plugins: [['inline-import', { extensions: ['.sql'] }]],
  };
};
