// Google returns to the iOS app through the scheme of its own OAuth client.
module.exports = ({ config }) => {
  const clientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID
  if (!clientId) return config
  return {
    ...config,
    plugins: [
      ...config.plugins,
      [
        '@react-native-google-signin/google-signin',
        {
          iosUrlScheme: clientId.split('.').reverse().join('.'),
        },
      ],
    ],
  }
}
