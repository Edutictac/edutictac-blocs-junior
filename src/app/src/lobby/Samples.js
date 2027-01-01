//////////////////////////////////////////////////
// Samples Screen
//////////////////////////////////////////////////

import Lobby from './Lobby';
import IO from '../iPad/IO';
import iOS from '../iPad/iOS';
import MediaLib from '../iPad/MediaLib';
import ScratchAudio from '../utils/ScratchAudio';
import Localization from '../utils/Localization';
import {gn, newHTML} from '../utils/lib';

let frame;
let currentKey = 'samples';
// Should ScratchJr projects be saved when the sample project is changed?
// Enabled for the PBS version; disabled for the ScratchJr version
// window.Settings.useStoryStarters

export default class Samples {
    static init (key) {
        frame = gn('htmlcontents');
        gn('tabicon').onmousedown = Samples.playHowTo;
        // junior: 'samples' (exemples) o 'challenges' (reptes); la graella sempre te id 'samples'
        var div = newHTML('div', 'samples off', frame);
        div.setAttribute('id', 'samples');
        Samples.display(key);
    }

    ////////////////////////////
    // Show Me How
    ////////////////////////////

    static playHowTo (e) {
        e.preventDefault();
        e.stopPropagation();
        ScratchAudio.sndFX('tap.wav');
        // junior: el boto de reproduir obri l'exemple «Introduccio rapida» (ja no hi ha video)
        window.location.href = 'editor.html?pmd5=samples/QuickIntro.txt&mode='
            + ((window.Settings.useStoryStarters) ? 'storyStarter' : 'look');
    }

    ////////////////////////////
    // Learn Samples
    ////////////////////////////

    static display (key) {
        var files = MediaLib[key];
        var div = gn('samples');
        currentKey = key;
        try {
            // l'editor ho usa per a tornar a la mateixa pestanya
            sessionStorage.setItem('juniorGallery', key == 'challenges' ? 'reptes' : 'help');
        } catch (e) {
            // sense sessionStorage tornem a Exemples
        }
        for (var i = 0; i < files.length; i++) {
            Samples.addLink(div, i, files[i]);
            Samples.requestFromServer(i, files[i], displayThumb);
        }
        // junior: marca com a fets els reptes que ja tenen una copia guardada
        if (key == 'challenges') {
            Samples.markSavedChallenges();
        }
        function displayThumb (pos, str) {
            var mt = gn('sample-' + pos);
            var data = IO.parseProjectData(JSON.parse(str)[0]);
            var name = mt.childNodes[1];

            // Localize sample project names
            var sampleName = data.name;
            sampleName = Localization.localize('SAMPLE_' + sampleName);

            name.textContent = sampleName;
            var cnv = mt.childNodes[0].childNodes[1];
            Samples.insertThumbnail(cnv, data.thumbnail);
            mt.onclick = function (evt) {
                Samples.loadMe(evt, mt);
            };
        }
        setTimeout(Samples.show, 10);
    }

    static show () {
        Lobby.busy = false;
        frame.parentNode.scrollTop = 0;
        gn('samples').className = 'samples on';
    }

    static loadMe (e, mt) {
        e.preventDefault();
        e.stopPropagation();
        ScratchAudio.sndFX('tap.wav');
        iOS.analyticsEvent('samples', 'sample_opened', mt.textContent);
        if (mt.savedId) {
            // junior: el repte ja te una copia; continua on es va deixar
            window.location.href = 'editor.html?pmd5=' + mt.savedId + '&mode=edit';
            return;
        }
        var md5 = mt.md5;
        window.location.href = 'editor.html?pmd5=' + md5 + '&mode='
            + ((window.Settings.useStoryStarters) ? 'storyStarter' : 'look')
            + (currentKey == 'challenges' ? '&gallery=reptes' : '');
    }

    // Les copies dels reptes es guarden amb gallery 'reptes:<plantilla>':
    // no ixen a "Els meus projectes" i permeten reprendre el repte.
    static markSavedChallenges () {
        var json = {};
        json.cond = 'deleted = ? AND gallery LIKE ?';
        json.items = ['id', 'gallery'];
        json.values = ['NO', 'reptes:%'];
        IO.query(iOS.database, json, function (result) {
            var rows = JSON.parse(result);
            for (var i = 0; i < rows.length; i++) {
                var row = IO.parseProjectData(rows[i]);
                var src = String(row.gallery).substring('reptes:'.length);
                var tb = Samples.findThumb(src);
                if (tb) {
                    tb.savedId = row.id;
                    tb.className += ' done';
                }
            }
        });
    }

    static findThumb (md5) {
        var div = gn('samples');
        for (var i = 0; div && (i < div.childElementCount); i++) {
            if (div.childNodes[i].md5 === md5) {
                return div.childNodes[i];
            }
        }
        return undefined;
    }

    static insertThumbnail (img, data) {
        var md5 = data.md5;
        if (md5) {
            img.style.backgroundImage = 'url(\'' + md5 + '\')';
        }
    }

    static addLink (parent, pos, md5) {
        var tb = newHTML('div', 'samplethumb', parent);
        tb.setAttribute('id', 'sample-' + pos);
        tb.md5 = md5;
        tb.type = 'samplethumb';
        var mt = newHTML('div', 'thumb pos' + (pos % 8), tb); // junior: la inclinacio es repeteix cada 8
        newHTML('div', 'woodframe', mt);
        newHTML('div', 'sampleicon', mt);
        var name = newHTML('p', undefined, tb);
        name.textContent = 'Sample ' + pos;
    }

    static requestFromServer (pos, url, whenDone) {
        var xmlrequest = new XMLHttpRequest();
        xmlrequest.addEventListener('error', transferFailed, false);
        xmlrequest.onreadystatechange = function () {
            if (xmlrequest.readyState == 4) {
                whenDone(pos, xmlrequest.responseText);
            }
        };
        xmlrequest.open('GET', url, true);
        xmlrequest.send(null);
        function transferFailed (e) {
            e.preventDefault();
            e.stopPropagation();
            // Failed loading
        }
    }
}
