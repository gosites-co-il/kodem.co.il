module.exports = {
  displayName: 'crm-feature-leads',
  preset: '../../../../jest.preset.js',
  testEnvironment: 'node',
  transform: {
    '^.+\\.[tj]s$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.spec.json' }],
  },
  moduleFileExtensions: ['ts', 'js', 'html'],
  coverageDirectory: '../../../../coverage/libs/modules/crm/feature-leads',
  moduleNameMapper: {
    '^@kodem/contracts$': '<rootDir>/../../../contracts/src/index.ts',
  },
};
