// junior: lectura segura d'SVG. Els dibuixos poden vindre d'un .sjr alié i els seus nodes
// acaben en la pàgina (importNode, editor de pintura): sense filtre, un <img onerror> o un
// onload executen codi. S'analitza en un document inert, es deixa només allò que dibuixa i
// després s'importa. Els bytes guardats no es toquen.
const SVGNS = 'http://www.w3.org/2000/svg';

const ALLOWED = new Set(['svg', 'g', 'defs', 'symbol', 'use', 'path', 'rect', 'circle', 'ellipse', 'line',
    'polyline', 'polygon', 'image', 'text', 'tspan', 'title', 'desc', 'clipPath', 'mask', 'pattern', 'marker',
    'linearGradient', 'radialGradient', 'stop', 'filter', 'feBlend', 'feColorMatrix', 'feComponentTransfer',
    'feComposite', 'feFlood', 'feFuncA', 'feFuncB', 'feFuncG', 'feFuncR', 'feGaussianBlur', 'feMerge',
    'feMergeNode', 'feOffset']);
const WITH_TEXT = new Set(['text', 'tspan', 'title', 'desc']);

function isSafeAttribute (name, value) {
    if (/^on/i.test(name)) {
        return false;
    }
    if (/(^|:)href$/i.test(name)) {
        return /^\s*(#|data:image\/)/i.test(value);
    }
    // url(#id) és local; qualsevol altra url() faria una petició
    if (/url\(\s*(?!['"]?#)/i.test(value)) {
        return false;
    }
    return name != 'style' || !/\\|image-set|src\(/i.test(value);
}

function clean (elem) {
    Array.from(elem.attributes).forEach(function (attr) {
        if (!isSafeAttribute(attr.name, attr.value)) {
            elem.removeAttributeNode(attr);
        }
    });
    Array.from(elem.childNodes).forEach(function (node) {
        if (node.nodeType == Node.ELEMENT_NODE) {
            if (node.namespaceURI == SVGNS && ALLOWED.has(node.localName)) {
                clean(node);
            } else {
                elem.removeChild(node);
            }
        } else if (node.nodeType != Node.TEXT_NODE || !WITH_TEXT.has(elem.localName)) {
            // SVG2Canvas recorre childNodes amb childElementCount: un comentari o un text
            // entre elements penjava l'editor
            elem.removeChild(node);
        }
    });
}

// Torna l'element <svg> net, creat en el document actual. Llança un error si no és un SVG.
export function parseSVG (str) {
    var root = new DOMParser().parseFromString(str, 'text/xml').documentElement;
    if (!root || root.namespaceURI != SVGNS || root.localName != 'svg') {
        throw new Error('Not an SVG image');
    }
    clean(root);
    return document.importNode(root, true);
}
