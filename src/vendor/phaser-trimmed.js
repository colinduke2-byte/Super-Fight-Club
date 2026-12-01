/**
 * The Phaser build the game ships (vite.config.ts aliases `phaser` to this file for production builds only; dev, tests and
 * types use the stock package). It is Phaser's own src/phaser.js minus what the game never touches: physics (Arcade and
 * Matter), tilemaps, sound (all audio is our own Web Audio graph and the game runs with `audio.noAudio`), the DOM element,
 * video, particles, meshes / shaders / lights and the other unused game objects, and every loader file type except the
 * sprite sheet (and the image file it builds on). The engine core, the WebGL renderer, scenes, input, cameras, textures,
 * tweens and timers are all still here. The utility namespaces (Math, Geom, Display, Structs, FX) hold only the members the
 * game reads through `Phaser.*` (Phaser's own modules require what they need directly, so they lose nothing), and Actions,
 * Curves, Utils, DOM, Create and Tweens (no `scene.tweens`: Phaser skips a default scene plugin that is not registered),
 * which the game never reads, are left out, and Input keeps only the pointer and the scene input plugin. Phaser's core gets a
 * small math core instead of the whole Math namespace (src/vendor/phaser-math-core.js, wired in vite.config.ts). About 150 KB
 * in all. (Data stays whole: requiring it registers the scene's `data` plugin, which the game uses.) tests/phaserTrim.test.ts fails
 * if the game starts using a `Phaser.*` member this file does not provide.
 *
 * Feature flags (`typeof WEBGL_RENDERER` ...) are set by the `phaserFlags` plugin in vite.config.ts, as Phaser's own
 * webpack build does.
 */

require('phaser/src/polyfills/requestVideoFrame');

var CONST = require('phaser/src/const');
var Extend = require('phaser/src/utils/object/Extend');


var GameObjects = {
    Events: require('phaser/src/gameobjects/events'),
    DisplayList: require('phaser/src/gameobjects/DisplayList'),
    GameObjectCreator: require('phaser/src/gameobjects/GameObjectCreator'),
    GameObjectFactory: require('phaser/src/gameobjects/GameObjectFactory'),
    UpdateList: require('phaser/src/gameobjects/UpdateList'),
    Components: require('phaser/src/gameobjects/components'),
    GetCalcMatrix: require('phaser/src/gameobjects/GetCalcMatrix'),
    BuildGameObject: require('phaser/src/gameobjects/BuildGameObject'),
    BuildGameObjectAnimation: require('phaser/src/gameobjects/BuildGameObjectAnimation'),
    GameObject: require('phaser/src/gameobjects/GameObject'),
    BitmapText: require('phaser/src/gameobjects/bitmaptext/static/BitmapText'),
    Graphics: require('phaser/src/gameobjects/graphics/Graphics'),
    Image: require('phaser/src/gameobjects/image/Image'),
    Layer: require('phaser/src/gameobjects/layer/Layer'),
    RetroFont: require('phaser/src/gameobjects/bitmaptext/RetroFont'),
    Sprite: require('phaser/src/gameobjects/sprite/Sprite'),
    Text: require('phaser/src/gameobjects/text/Text'),
    TileSprite: require('phaser/src/gameobjects/tilesprite/TileSprite'),
    Shape: require('phaser/src/gameobjects/shape/Shape'),
    Rectangle: require('phaser/src/gameobjects/shape/rectangle/Rectangle'),
    Factories: {
        Graphics: require('phaser/src/gameobjects/graphics/GraphicsFactory'),
        Image: require('phaser/src/gameobjects/image/ImageFactory'),
        Layer: require('phaser/src/gameobjects/layer/LayerFactory'),
        Sprite: require('phaser/src/gameobjects/sprite/SpriteFactory'),
        StaticBitmapText: require('phaser/src/gameobjects/bitmaptext/static/BitmapTextFactory'),
        Text: require('phaser/src/gameobjects/text/TextFactory'),
        TileSprite: require('phaser/src/gameobjects/tilesprite/TileSpriteFactory'),
        Rectangle: require('phaser/src/gameobjects/shape/rectangle/RectangleFactory')
    },
    Creators: {
        Graphics: require('phaser/src/gameobjects/graphics/GraphicsCreator'),
        Image: require('phaser/src/gameobjects/image/ImageCreator'),
        Layer: require('phaser/src/gameobjects/layer/LayerCreator'),
        Sprite: require('phaser/src/gameobjects/sprite/SpriteCreator'),
        StaticBitmapText: require('phaser/src/gameobjects/bitmaptext/static/BitmapTextCreator'),
        Text: require('phaser/src/gameobjects/text/TextCreator'),
        TileSprite: require('phaser/src/gameobjects/tilesprite/TileSpriteCreator')
    }
};

var Loader = {
    FileTypes: {
        ImageFile: require('phaser/src/loader/filetypes/ImageFile'),
        SpriteSheetFile: require('phaser/src/loader/filetypes/SpriteSheetFile')
    },
    File: require('phaser/src/loader/File'),
    FileTypesManager: require('phaser/src/loader/FileTypesManager'),
    GetURL: require('phaser/src/loader/GetURL'),
    LoaderPlugin: require('phaser/src/loader/LoaderPlugin'),
    MergeXHRSettings: require('phaser/src/loader/MergeXHRSettings'),
    MultiFile: require('phaser/src/loader/MultiFile'),
    XHRLoader: require('phaser/src/loader/XHRLoader'),
    XHRSettings: require('phaser/src/loader/XHRSettings')
};
Extend(false, Loader, require('phaser/src/loader/const'));
Loader.Events = require('phaser/src/loader/events');

// Input: what the game reads (Pointer, Events) and the scene's input plugin (requiring it registers it). The keyboard and
// gamepad plugins are left out: the game has its own keyboard and pad input and starts Phaser with both turned off.
var Input = Extend(false, {
    Events: require('phaser/src/input/events'),
    InputPlugin: require('phaser/src/input/InputPlugin'),
    Pointer: require('phaser/src/input/Pointer')
}, require('phaser/src/input/const'));

var Phaser = {
    Animations: require('phaser/src/animations'),
    BlendModes: require('phaser/src/renderer/BlendModes'),
    Cache: require('phaser/src/cache'),
    Cameras: require('phaser/src/cameras'),
    Core: require('phaser/src/core'),
    Class: require('phaser/src/utils/Class'),
    Display: { Color: require('phaser/src/display/color') },
    Data: require('phaser/src/data'),
    Events: require('phaser/src/events'),
    FX: { ColorMatrix: require('phaser/src/fx/ColorMatrix') },
    Game: require('phaser/src/core/Game'),
    GameObjects: GameObjects,
    Geom: { Point: require('phaser/src/geom/point/Point'), Rectangle: require('phaser/src/geom/rectangle/Rectangle'), Polygon: { Earcut: require('phaser/src/geom/polygon/Earcut') } },
    Input: Input,
    Loader: Loader,
    Math: { Vector2: require('phaser/src/math/Vector2'), Clamp: require('phaser/src/math/Clamp'), Linear: require('phaser/src/math/Linear'), TAU: require('phaser/src/math/const').TAU },
    Plugins: require('phaser/src/plugins'),
    Renderer: require('phaser/src/renderer'),
    Scale: require('phaser/src/scale'),
    ScaleModes: require('phaser/src/renderer/ScaleModes'),
    Scene: require('phaser/src/scene/Scene'),
    Scenes: require('phaser/src/scene'),
    Structs: { Size: require('phaser/src/structs/Size'), Map: require('phaser/src/structs/Map') },
    Textures: require('phaser/src/textures'),
    Time: require('phaser/src/time')
};

Phaser = Extend(false, Phaser, CONST);

module.exports = Phaser;

globalThis.Phaser = Phaser;
