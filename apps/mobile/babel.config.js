module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    plugins: [
      // react-native-reanimated's babel plugin must be last.
      'react-native-reanimated/plugin',
    ],
  };
};
