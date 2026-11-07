const app = require('./app.json').expo;
const googleMapsApiKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;

const mapsPlugin = googleMapsApiKey
  ? [
      'react-native-maps',
      {
        androidGoogleMapsApiKey: googleMapsApiKey,
        iosGoogleMapsApiKey: googleMapsApiKey,
      },
    ]
  : null;

module.exports = ({ config }) => ({
  ...config,
  ...app,
  name: 'QAir',
  icon: './assets/logo.png',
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
    ...(mapsPlugin ? [mapsPlugin] : []),
  ],
});
