import JSZip from 'jszip';

import iOS from './iOS';
import MediaLib from './MediaLib';
import {setCanvasSize, drawThumbnail, gn} from '../utils/lib';
import Lobby from '../lobby/Lobby';
import SVG2Canvas from '../utils/SVG2Canvas';
import {parseSVG} from '../utils/SafeSVG';

const database = 'projects';
const collectLibraryAssets = false;

// junior: límits i forma dels .sjr que s'importen
const MAX_SJR_BYTES = 100 * 1024 * 1024;
const sjrEntryRe = /^([^\/]+\/)?data\.json$|^[^\/]+\/(thumbnails|characters|backgrounds|sounds)\/[^\/.][^\/]*\.[a-z0-9]+$/i;

// Sharing state
let zipFile = null;
let zipAssetsExpected = 0;
let zipAssetsActual = 0;
let zipFileName = '';
let shareName = '';

export default class IO {
    static get maxSjrBytes () {
        return MAX_SJR_BYTES;
    }

    static get zipFileName () {
        return zipFileName;
    }

    static get shareName () {
        return shareName;
    }

    /**
     * Synchronous requests are normally not recommended, but in this case we're
     * going to file URLs so this should be okay.
     */
    static requestSynchronous (url) {
        var request = new XMLHttpRequest();
        request.open('GET', url, false);
        request.send(null);
        if (request.status === 0 || request.status === 200) {
            return request.responseText;
        } else {
            // Failed synchronous loading
            return '';
        }
    }

    static requestFromServer (url, whenDone) {
      
        iOS.waitForInterface(function() {
        	iOS.gettextresource(url, whenDone);
        });
        
    }

    static getThumbnail (str, w, h, destw, desth) {
        str = str.replace(/>\s*</g, '><');
        var extxml = parseSVG(str);
        var srccnv = document.createElement('canvas');
        setCanvasSize(srccnv, w, h);
        var ctx = srccnv.getContext('2d');
        for (var i = 0; i < extxml.childElementCount; i++) {
            SVG2Canvas.drawLayer(extxml.childNodes[i], ctx);
        }
        if (!destw || !desth) {
            return srccnv.toDataURL('image/png');
        }
        var cnv = document.createElement('canvas');
        setCanvasSize(cnv, destw, desth);
        drawThumbnail(srccnv, cnv);
        return cnv.toDataURL('image/png');
    }

    // in iOS casting an svg url in a img.src works except when the SVG has images.
    // This code avoids that bug
    // also when in debug mode you need to get the base64 to avoid sandboxing issues
    static getAsset (md5, fcn) { // returns either a link or a base64 dataurl
        if (MediaLib.keys[md5]) {
            fcn(MediaLib.path + md5); return;
        } // just url link assets do not have photos
        if (md5.indexOf('/') > -1) {
            IO.requestFromServer(md5, gotit); // get url contents
            return;
        }
        if ((IO.getExtension(md5) == 'png') && iOS.path) {
            fcn(iOS.path + md5); // only if it is not in debug mode
        } else {
            iOS.getmedia(md5, nextStep);
        } // get url contents

        function gotit (str) {
            if (!str) { // junior: una miniatura que no es troba no ha de deixar la llista a mitges
                return;
            }
            var base64 = IO.getImageDataURL(md5, btoa(str));
            if (str.indexOf('xlink:href') < 0) {
                fcn(md5); // does not have embedded images
            } else {
                IO.getImagesInSVG(str, function () {
                    fcn(base64);
                });
            } // base64 dataurl
        }

        function nextStep (dataurl) { // iOS 7 requires to read the internal base64 images before returning contents
            var str = atob(dataurl);
            if ((str.indexOf('xlink:href') < 0) && iOS.path) {
                fcn(iOS.path + md5); // does not have embedded images
            } else {
                var base64 = IO.getImageDataURL(md5, dataurl);
                IO.getImagesInSVG(str, function () {
                    fcn(base64);
                }); // base64 dataurl
            }
        }
    }

    static getImagesInSVG (str, whenDone) {
        str = str.replace(/>\s*</g, '><');
        if (str.indexOf('xlink:href') < 0) {
            whenDone(); // needs this in case of reading a PNG in debug mode
        } else {
            loadInnerImages(str, whenDone);
        }

        function loadInnerImages (str, whenDone) {
            var extxml = parseSVG(str);
            var images = IO.getImages(extxml, []);
            var imageCount = images.length;
            if (imageCount < 1) { // junior: xlink:href sense cap imatge, o imatges filtrades
                whenDone();
                return;
            }
            for (var i = 0; i < images.length; i++) {
                var dataurl = images[i].getAttribute('xlink:href');
                var svgimg = document.createElement('img');
                svgimg.src = dataurl;
                if (!svgimg.complete) {
                    svgimg.onload = function () {
                        readToLad();
                    };
                    svgimg.onerror = readToLad; // junior: una imatge trencada no ha de penjar la càrrega
                } else {
                    readToLad();
                }
            }

            function readToLad () {
                imageCount--;
                if (imageCount < 1) {
                    extxml = null;
                    whenDone();
                }
            }
        }
    }

    static getImages (p, res) {
        for (var i = 0; i < p.childNodes.length; i++) {
            var elem = p.childNodes[i];
            if (elem.nodeName == 'metadata') {
                continue;
            }
            if (elem.nodeName == 'defs') {
                continue;
            }
            if (elem.nodeName == 'sodipodi:namedview') {
                continue;
            }
            if (elem.nodeName == '#comment') {
                continue;
            }
            if (elem.nodeName == 'image') {
                res.push(elem);
            }
            if (elem.nodeName == 'g') {
                IO.getImages(elem, res);
            }
        }
        return res;
    }
    static getImageDataURL (md5, data) {
        var header = '';
        switch (IO.getExtension(md5)) {
        case 'svg': header = 'data:image/svg+xml;base64,';
            break;
        case 'png': header = 'data:image/png;base64,';
            break;
        }
        return header + data;
    }

    static getObject (md5, fcn) {
        md5 = String(md5); // junior: l'id d'un projecte creat en aquesta sessio arriba com a numero
        if (md5.indexOf('/') > -1) {
            var gotit = function (str) {
                fcn(str);
            };
            IO.requestFromServer(md5, gotit);
        } else {
            IO.getObjectinDB(database, md5, fcn);
        }
    }

    static getObjectinDB (db, md5, fcn) {
        var json = {};
        json.stmt = 'select * from ' + db + ' where id = ?';
        json.values = [md5];
        iOS.query(json, fcn);
    }

    static setMedia (data, type, fcn) {
        iOS.setmedia(btoa(data), type, fcn);
    }

    static query (type, obj, fcn) {
        var json = {};
        json.stmt = 'select ' + obj.items + ' from ' + type +
            ' where ' + obj.cond + (obj.order ? ' order by ' + obj.order : '');
        json.values = obj.values;
        iOS.query(json, fcn);
    }

    static deleteobject (type, id, fcn) {
        var json = {};
        json.stmt = 'delete from ' + type + ' where id = ?';
        json.values = [id];
        iOS.stmt(json, fcn);
    }

    ////////////////////////
    // projects
    ///////////////////////
    /*
        +[id] =>  // SQL ID creates this
        [deleted] =>
        [name] =>
        [json] => project data
        [thumb] =>
        [mtime] => modification time
    */

    static createProject (obj, fcn) {
        var json = {};
        var keylist = ['name', 'version', 'deleted', 'mtime', 'isgift'];
        var values = '?,?,?,?,?';
        var mtime = (new Date()).getTime().toString();
        var isGift = obj.isgift ? obj.isgift : '0';
        json.values = [obj.name, obj.version, 'NO', mtime, isGift];
        if (obj.json) {
            addValue('json', JSON.stringify(obj.json));
        }
        if (obj.thumbnail) {
            addValue('thumbnail', JSON.stringify(obj.thumbnail));
        }
        if (obj.gallery) {
            addValue('gallery', obj.gallery);
        }
        json.stmt = 'insert into ' + database + ' (' + keylist.toString() + ') values (' + values + ')';
        iOS.stmt(json, fcn);
        function addValue (key, str) {
            keylist.push(key);
            values += ',?';
            json.values.push(str);
        }
    }

    static saveProject (obj, fcn) {
        var json = {};
        var keylist = ['version = ?', 'deleted = ?', 'name = ?', 'json = ?', 'thumbnail = ?', 'mtime = ?'];
        json.values = [obj.version, obj.deleted, obj.name, JSON.stringify(obj.json),
            JSON.stringify(obj.thumbnail), (new Date()).getTime().toString(), obj.id];
        json.stmt = 'update ' + database + ' set ' + keylist.toString() + ' where id = ?'; // junior: l'id pot vindre de l'adreça
        iOS.stmt(json, fcn);
    }

    // Since saveProject is changing the modified time of the project,
    // let's just simply update the isgift flag in a separate function...
    static setProjectIsGift (obj, fcn) {
        var json = {};
        var keylist = ['isgift = ?'];
        json.values = [obj.isgift, obj.id];
        json.stmt = 'update ' + database + ' set ' + keylist.toString() + ' where id = ?';
        iOS.stmt(json, fcn);
    }

    static getExtension (str) {
        return str.substring(str.indexOf('.') + 1, str.length);
    }

    static getFilename (str) {
        return str.substring(0, str.indexOf('.'));
    }

    static parseProjectData (data) {
        var res = {};
        for (var key in data) {
            res[key.toLowerCase()] = data[key];
        }
        return res;
    }

    //////////////////
    // Sharing
    ////////////////////

    static zipProject (projectReference, finished) {
        IO.getObject(projectReference, function (projectFromDB) {
            var projectMetadata = {
                'thumbnails': [],
                'characters': [],
                'backgrounds': [],
                'sounds': []
            };
            var jsonData = IO.parseProjectData(JSON.parse(projectFromDB)[0]);

            // Collect project assets for inclusion in zip file
            // Parse JSON representations of project data / thumbnail into usable types
            if (typeof jsonData.json == 'string') {
                jsonData.json = JSON.parse(jsonData.json);
            }
            if (typeof jsonData.thumbnail == 'string') {
                jsonData.thumbnail = JSON.parse(jsonData.thumbnail);
            }

            // Method to determine if a particular asset needs to be collected
            // If it does, save the reference in projectMetadata for collection
            var collectAsset = function (assetType, md5) {
                if (md5 && (typeof md5 !== 'undefined')) {
                    if (md5.indexOf('samples/') < 0) { // Exclude sample assets
                        if (collectLibraryAssets) {
                            // Behavior if we want to collect and package library assets
                            if (projectMetadata[assetType].indexOf(md5) < 0 && MediaLib.sounds.indexOf(md5) < 0) {
                                projectMetadata[assetType].push(md5);
                            }
                        } else {
                            // Otherwise, first check if it's in the library
                            if (md5 && (typeof md5 !== 'undefined') &&
                                !MediaLib.keys[md5] && MediaLib.sounds.indexOf(md5) < 0) {
                                if (projectMetadata[assetType].indexOf(md5) < 0) {
                                    projectMetadata[assetType].push(md5);
                                }
                            }
                        }
                    }
                }
            };

            // Project thumbnail
            collectAsset('thumbnails', jsonData.thumbnail.md5);

            var projectData = jsonData.json;

            // Data for each page
            for (var p = 0; p < projectData.pages.length; p++) {
                var pageReference = projectData.pages[p];
                var page = projectData[pageReference];

                // Page background
                collectAsset('backgrounds', page.md5);

                // Sprites
                for (var s = 0; s < page.sprites.length; s++) {
                    var spriteReference = page.sprites[s];
                    var sprite = page[spriteReference];

                    if (sprite.type != 'sprite') {
                        continue;
                    }

                    // Sprite image
                    collectAsset('characters', sprite.md5);

                    // Sprite's recorded sounds
                    for (var snd = 0; snd < sprite.sounds.length; snd++) {
                        collectAsset('sounds', sprite.sounds[snd]);
                    }
                }
            }

            // Get the media in projectMetadata and add it to a zip file
            zipFile = new JSZip();
            zipFile.folder('project');

            var projectDataForZip = JSON.stringify(jsonData);
            zipFile.file('project/data.json', projectDataForZip, {});

            zipAssetsExpected = 0;
            zipAssetsActual = 0;

            // Generic function for adding media to the zip file
            var addMediaToZip = function (folder, md5) {
                var addB64ToZip = function (b64data) {
                    zipFile.file('project/' + folder + '/' + md5, b64data, {
                        base64: true,
                        createFolders: true
                    });
                    zipAssetsActual++;
                };
                // Determine if the md5 is a MediaLib file or a user one, and download it appropriately
                // See also, Sprite.getAsset
                if (md5 in MediaLib.keys) {
                    // Library character
                    IO.requestFromServer(MediaLib.path + md5, function (raw) {
                        addB64ToZip(btoa(raw));
                    });
                } else {
                    // User file
                    iOS.getmedia(md5, addB64ToZip);
                }
            };

            // Add each type of media
            for (var j = 0; j < projectMetadata.thumbnails.length; j++) {
                addMediaToZip('thumbnails', projectMetadata.thumbnails[j]);
                zipAssetsExpected++;
            }

            for (var k = 0; k < projectMetadata.characters.length; k++) {
                addMediaToZip('characters', projectMetadata.characters[k]);
                zipAssetsExpected++;
            }

            for (var l = 0; l < projectMetadata.backgrounds.length; l++) {
                addMediaToZip('backgrounds', projectMetadata.backgrounds[l]);
                zipAssetsExpected++;
            }

            for (var m = 0; m < projectMetadata.sounds.length; m++) {
                addMediaToZip('sounds', projectMetadata.sounds[m]);
                zipAssetsExpected++;
            }

            // Now the UI should wait for actual media count to equal expected media count
            // This could pause if getmedia takes a long time, for example,
            // if we have many large sprites or large sounds

            // strip spaces and sanitize filename, including windows reserved names even though
            // kids are unlikely to name their project lpt1 etc.
            var illegalRe = /[\/\?<>\\:\*\|":]/g;
            var controlRe = /[\x00-\x1f\x80-\x9f]/g;  // eslint-disable-line no-control-regex
            var reservedRe = /^\.+$/;
            var windowsReservedRe = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
            var windowsTrailingRe = /[\. ]+$/;

            zipFileName = jsonData.name.trim(); // junior: conserva els espais ("3. El laberint.sjr")
            zipFileName = zipFileName
                .replace(illegalRe, '_')
                .replace(controlRe, '_')
                .replace(reservedRe, '_')
                .replace(windowsReservedRe, '_')
                .replace(windowsTrailingRe, '_');
            shareName = jsonData.name;

            function checkStatus () {
                if ((zipAssetsActual / zipAssetsExpected) == 1) {
                    // junior: JSZip 3 (API asincrona)
                    zipFile.generateAsync({
                        type: 'base64',
                        compression: 'STORE'
                    }).then(finished);
                } else {
                    setTimeout(checkStatus, 200);
                }
            }
            checkStatus();
        });
    }

    static uniqueProjectName (jsonData, callback, useOne) {
        // Ensure the project name is not a duplicate

        // Split project name from trailing number
        // Returns [project name, number]
        // E.g., "Project 2" -> ["Project", 2]
        // "My project" -> ["My project", null];
        var nameAndNumber = function (name) {
            var splitName = name.split(' ');
            var lastPart = splitName.pop();
            if (!isNaN(lastPart)) {
                return {
                    'name': splitName.join(' '),
                    'number': parseInt(lastPart)
                };
            } else {
                return {
                    'name': name,
                    'number': null
                };
            }
        };

        var giftProjectNameParts = nameAndNumber(jsonData.name);

        // Get project names already existing in the DB
        var json = {};
        json.cond = 'deleted = ? AND gallery IS NULL';
        json.items = ['name'];
        json.values = ['NO'];
        IO.query(iOS.database, json, function (existingProjects) {
            var newNumber = null;

            existingProjects = JSON.parse(existingProjects);
            for (var i = 0; i < existingProjects.length; i++) {
                var existingProjectName = IO.parseProjectData(existingProjects[i]).name;
                var existingProjectNameParts = nameAndNumber(existingProjectName);
                if (giftProjectNameParts.name == existingProjectNameParts.name) {
                    if (existingProjectNameParts.number != null) {
                        // "My project 2" -> "My project 3"
                        newNumber = existingProjectNameParts.number + 1;
                    } else {
                        // "My project" -> "My project 2"
                        newNumber = 2;
                    }
                }

            }

            if (newNumber != null && (!giftProjectNameParts.number || newNumber > giftProjectNameParts.number)) {
                // A duplicate project name exists - update it
                jsonData.name = giftProjectNameParts.name + ' ' + newNumber;
            } else if (useOne) {
                jsonData.name = giftProjectNameParts.name + ' 1';
            }
            callback(jsonData);
        });
    }

    // Receive a base64-encoded zip from iOS (upon open a project)
    // junior: JSZip 3 nomes llig de manera asincrona; extraiem primer tots els fitxers
    // i despres fem el processament original. Torna una promesa (rebutjada si el fitxer no es valid).
    static loadProjectFromSjr (b64data) {
        return JSZip.loadAsync(b64data, {
            'base64': true
        }).then(IO.readSjrEntries).then(function (entries) {
            var project = entries.filter(function (e) {
                return e.relativePath.split('/').pop() == 'data.json';
            });
            if (project.length != 1) {
                throw new Error('No data.json in .sjr');
            }
            IO.checkSjrProject(JSON.parse(project[0].data));
            entries.forEach(IO.checkSjrImage);
            IO.processSjrEntries(entries);
        });
    }

    // junior: extrau els fitxers coneguts, un darrere de l'altre, i para si s'expandixen massa.
    // La mida que declara el zip no és de fiar: es compten els bytes que van eixint.
    static readSjrEntries (zip) {
        var files = [];
        zip.forEach(function (relativePath, file) {
            if (!file.dir && sjrEntryRe.test(relativePath)) {
                files.push(file);
            }
        });
        var available = MAX_SJR_BYTES;
        var entries = [];
        function readNext () {
            var file = files[entries.length];
            if (!file) {
                return entries;
            }
            return new Promise(function (resolve, reject) {
                var chunks = [];
                var isJson = file.name.split('/').pop() == 'data.json';
                var stream = file.internalStream(isJson ? 'string' : 'binarystring');
                stream.on('data', function (chunk) {
                    available -= chunk.length;
                    if (available < 0) {
                        stream.pause();
                        chunks = [];
                        reject(new Error('.sjr too big'));
                        return;
                    }
                    chunks.push(chunk);
                }).on('error', reject).on('end', function () {
                    resolve({relativePath: file.name, dir: false, data: chunks.join('')});
                }).resume();
            }).then(function (entry) {
                entries.push(entry);
                return readNext();
            });
        }
        return Promise.resolve().then(readNext);
    }

    // junior: comprova el projecte abans de guardar res; si falla, no queda a mitges.
    // Les referències són noms de fitxer (o samples/<nom>), mai adreces.
    static checkSjrProject (data) {
        function check (md5) {
            if (md5 && !/^(samples\/)?[^\/\\:]+$/.test(md5)) {
                throw new Error('Unexpected reference in .sjr');
            }
        }
        check(data.thumbnail && data.thumbnail.md5);
        data.json.pages.forEach(function (id) {
            var page = data.json[id];
            check(page.md5);
            page.sprites.forEach(function (name) {
                var sprite = page[name];
                check(sprite.md5);
                (sprite.sounds || []).forEach(check);
            });
        });
    }

    static checkSjrImage (entry) {
        var folder = entry.relativePath.split('/')[1];
        var fullName = entry.relativePath.split('/').pop();
        if ((folder == 'characters' || folder == 'backgrounds') && !(fullName in MediaLib.keys)) {
            parseSVG(entry.data);
        }
    }

    static processSjrEntries (entries) {
        // Together, these two provide a "progress" indication
        // that lets us know when to refresh the lobby (when sE/sA = 1)
        var saveExpected = 0; // How many assets we expect to save - updated as we process the zip
        var saveActual = 0; // How many assets actually saved - updated as we make IO saves

        var receivedZip = {
            forEach: function (fn) {
                entries.forEach(function (e) {
                    fn(e.relativePath, e);
                });
            }
        };

        // To store character MD5 -> character name map
        // The character name is stored in the project JSON; when we load
        // the actual SVG asset, we need the associated name for storage in the DB
        var characterNames = {};

        // First find the data.json project file
        
        // REVIEW: this used to be recievedZip.filter but was never returning false to filter anything...  
        // switching to forEach instead.
        receivedZip.forEach(function (relativePath, file) { 
            if (file.dir) {
                return;
            }
            var fullName = relativePath.split('/').pop();
            if (fullName == 'data.json') {
                var jsonData = JSON.parse(file.data);

                // To require an upgrade, change the major version numbers in .html files and here...
                var currentVersion = 1;
                var projectVersion = parseInt(jsonData.version.replace('iOSv', '')) || 0;

                if (projectVersion > currentVersion) {
                    throw new Error('Project created in a new version of ScratchJr. Please upgrade ScratchJr.');
                }

                // junior: el lobby tambe ha d'esperar que es cree el projecte, no sols els recursos
                saveExpected++;
                delete jsonData.gallery; // junior: la còpia d'un repte s'ha de vore en "Els meus projectes"
                IO.uniqueProjectName(jsonData, function (jsonData) {
                    jsonData.isgift = '1'; // Project will display with a bow and ribbon
                    IO.createProject(jsonData, function () {
                        saveActual++;
                    });
                });

                // Build map of character filename -> character name
                var projectData = jsonData.json;
                for (var p = 0; p < projectData.pages.length; p++) {
                    var pageReference = projectData.pages[p];
                    var page = projectData[pageReference];
                    for (var s = 0; s < page.sprites.length; s++) {
                        var spriteReference = page.sprites[s];
                        var sprite = page[spriteReference];
                        // Store a database-friendly sprite name
                        if (sprite.type == 'sprite') {
                            characterNames[sprite.md5] = (
                                ((unescape(sprite.name)).replace(/[0-9]/g, '')).replace(/\s*/g, '')
                            );
                        }
                    }
                }
            }
        });

        // Filter out each asset type for storage
        // REVIEW: this used to be recievedZip.filter but was never returning false to filter anything...  
        // switching to forEach instead.
        receivedZip.forEach(function (relativePath, file) { 
            if (file.dir) {
                return;
            }
            saveExpected++; // We expect to save something for each non-directory

            var subFolder = relativePath.split('/')[1]; // should be {backgrounds, characters, thumbnails, sounds}

            // Filename processing
            var fullName = relativePath.split('/').pop(); // e.g. Cat.svg
            var name = fullName.split('.')[0]; // e.g. Cat
            var ext = fullName.split('.').pop(); // e.g. svg

            if (!name || !ext) {
                return;
            }

            // Don't save items we already have in the MediaLib
            if (fullName in MediaLib.keys) {
                saveActual++;
                return;
            }

            // File data and base64-encoded data
            var data = file.data;
            var b2data = btoa(data);
            // junior: si ja hi ha un fitxer amb eixe nom, és d'un altre projecte: no es canvia
            iOS.getfile(name + '.' + ext, function (stored) {
                if (stored) {
                    b2data = stored;
                    data = atob(stored);
                }
            });

            if (subFolder == 'thumbnails' || subFolder == 'sounds') {
                // Save these immediately to the filesystem - no additional processing necessary
                iOS.setmedianame(b2data, name, ext, function () {
                    saveActual++;
                });
            } else if (subFolder == 'characters') {
                // This code is messy - needs a refactor sometime for all the database calls/duplication for bkgs...

                // Save the character, generate its thumbnail, and add entry to the database
                iOS.setmedianame(b2data, name, ext, function () { // Saves the SVG
                    // Parse SVG to determine width/height
                    var svgRoot = parseSVG(data);
                    var width = svgRoot.width.baseVal.value;
                    var height = svgRoot.height.baseVal.value;
                    var scale = '0.5'; // fixed value - see PaintIO

                    IO.getImagesInSVG(data, gotSVGImages);

                    function gotSVGImages () {
                        var thumbnailDataURL = IO.getThumbnail(data, width, height, 120, 90);

                        var thumbnailPngBase64 = thumbnailDataURL.split(',')[1];

                        var charName = characterNames[fullName];

                        iOS.setmedia(thumbnailPngBase64, 'png', function (thumbnailMD5) {
                            // Sprite thumbnail is saved - save character to the DB

                            // First ensure that this character doesn't already exist in the exact form
                            var json = {};
                            json.cond = ('ext = ? AND md5 = ? AND altmd5 = ? AND name = ? ' +
                                'AND scale = ? AND width = ? AND height = ?');
                            json.items = ['*'];
                            json.values = ['svg', fullName, thumbnailMD5,
                                charName, scale, width.toString(), height.toString()];
                            json.order = 'ctime desc';
                            IO.query('usershapes', json, function (results) {
                                results = JSON.parse(results);
                                if (results.length == 0) {
                                    // This character doesn't already exist - insert it
                                    var json = {};
                                    var keylist = ['scale', 'md5', 'altmd5',
                                        'version', 'width', 'height', 'ext', 'name'];
                                    var values = '?,?,?,?,?,?,?,?';
                                    json.values = [scale, fullName, thumbnailMD5, 'iOSv01',
                                        width.toString(), height.toString(), 'svg', charName];
                                    json.stmt = 'insert into usershapes ('
                                        + keylist.toString() + ') values (' + values + ')';

                                    iOS.stmt(json, function () {
                                        saveActual++;
                                    });
                                } else {
                                    saveActual++;
                                }
                            });
                        });
                    }
                });
            } else if (subFolder == 'backgrounds') {
                // Same idea as characters, but the dimensions are fixed
                iOS.setmedianame(b2data, name, ext, function () {
                    IO.getImagesInSVG(data, gotSVGImages);

                    function gotSVGImages () {
                        var thumbnailDataURL = IO.getThumbnail(data, 480, 360, 120, 90);
                        var thumbnailPngBase64 = thumbnailDataURL.split(',')[1];
                        iOS.setmedia(thumbnailPngBase64, 'png', function (thumbnailMD5) {

                            // First ensure that this bg doesn't already exist in the exact form
                            var json = {};
                            json.cond = 'ext = ? AND md5 = ? AND altmd5 = ?';
                            json.items = ['*'];
                            json.values = ['svg', fullName, thumbnailMD5];
                            json.order = 'ctime desc';
                            IO.query('userbkgs', json, function (results) {
                                results = JSON.parse(results);
                                if (results.length == 0) {
                                    // Background is unique, insert into the library
                                    var json = {};
                                    var keylist = ['md5', 'altmd5', 'version', 'width', 'height', 'ext'];
                                    var values = '?,?,?,?,?,?';
                                    json.values = [fullName, thumbnailMD5, 'iOSv01', '480', '360', 'svg'];
                                    json.stmt = 'insert into userbkgs (' + keylist.toString() +
                                        ') values (' + values + ')';
                                    iOS.stmt(json, function () {
                                        saveActual++;
                                    });
                                } else {
                                    saveActual++;
                                }
                            });
                        });
                    }
                });
            } else {
                saveActual++; // Ignore this file - someone messed with the SJR...
            }
        });

        // For updating the Lobby UI - if we're on the lobby page when receiving a project, refresh it
        function refreshLobby () {
            if (gn('hometab') !== null) { // Check if we're on the lobby page
                // junior: setPage no fa res mentre el lobby encara s'esta pintant (busy)
                if (saveActual == saveExpected && !Lobby.busy) {
                    Lobby.setPage('home');
                } else { // Waiting for assets to be saved
                    setTimeout(refreshLobby, 100);
                }
            }
        }
        refreshLobby();
    }
}
