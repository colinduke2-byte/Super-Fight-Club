/**
 * What Phaser's core reads from its Math namespace (core/Config.js seeds `RND`; utils/object/GetAdvancedValue.js draws from
 * it), in place of the whole namespace (3D matrices, quaternions, easing tables ... ~20 KB the game never uses). vite.config.ts
 * resolves those two modules' `require('../math')` here in production builds; tests/phaserTrim.test.ts fails if either starts
 * reading another member.
 */
var RandomDataGenerator = require('phaser/src/math/random-data-generator/RandomDataGenerator');

module.exports = {
    RandomDataGenerator: RandomDataGenerator,
    RND: new RandomDataGenerator()
};
