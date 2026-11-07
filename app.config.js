const app = require('./app.json').expo;
const googleMapsApiKey =
  process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ||
  app?.android?.config?.googleMaps?.apiKey ||
  'AIzaSyAOVYRIgupAurZup5y1PRh8Ismb1A3lLao';

const mapsPlugin = [
  'react-native-maps',
  {
    androidGoogleMapsApiKey: googleMapsApiKey,
    iosGoogleMapsApiKey: googleMapsApiKey,
  },
];

module.exports = ({ config }) => ({
  ...config,
  ...app,
  name: 'QAir',
  icon: './assets/logo.png',
  android: {
    ...app.android,
    config: {
      ...app.android?.config,
      googleMaps: {
        apiKey: googleMapsApiKey,
      },
    },
  },
  ios: {
    ...app.ios,
    config: {
      ...app.ios?.config,
      googleMapsApiKey: googleMapsApiKey,
    },
  },
  plugins: [
    ...(app.plugins ?? []),
    'expo-font',
    'expo-asset',
    'expo-notifications',
    [
      'expo-location',
      {
        locationWhenInUsePermission:
          'QAir uses your location to show your position and record inhaler triggers.',
      },
    ],
    mapsPlugin,
  ],
});
