module.exports = {
  displayName: 'crm-feature-contacts',
  preset: '../../../../jest.preset.js',
  testEnvironment: 'node',
  transform: {
    '^.+\\.[tj]s$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.spec.json' }],
  },
  moduleFileExtensions: ['ts', 'js', 'html'],
  coverageDirectory: '../../../../coverage/libs/modules/crm/feature-contacts',
  moduleNameMapper: {
    '^@kodem/contracts$': '<rootDir>/../../../contracts/src/index.ts',
  },
};
