module.exports = {
  testEnvironment: 'jsdom',
  testMatch: [
    '**/tests/**/*.test.js',
    '**/tests/**/*.property.test.js'
  ],
  collectCoverageFrom: [
    'js/**/*.js',
    '!**/node_modules/**',
    '!**/tests/**'
  ],
  verbose: true
};
