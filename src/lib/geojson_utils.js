'use strict';

const { geoArea } = require('d3-geo');
var BADNUM = require('../constants/numerical').BADNUM;

/**
 * Convert calcTrace to GeoJSON 'MultiLineString' coordinate arrays
 *
 * @param {object} calcTrace
 *  gd.calcdata item.
 *  Note that calcTrace[i].lonlat is assumed to be defined
 *
 * @return {array}
 *  return line coords array (or array of arrays)
 *
 */
exports.calcTraceToLineCoords = function(calcTrace) {
    var trace = calcTrace[0].trace;
    var connectgaps = trace.connectgaps;

    var coords = [];
    var lineString = [];

    for(var i = 0; i < calcTrace.length; i++) {
        var calcPt = calcTrace[i];
        var lonlat = calcPt.lonlat;

        if(lonlat[0] !== BADNUM) {
            lineString.push(lonlat);
        } else if(!connectgaps && lineString.length > 0) {
            coords.push(lineString);
            lineString = [];
        }
    }

    if(lineString.length > 0) {
        coords.push(lineString);
    }

    return coords;
};


/**
 * Make line ('LineString' or 'MultiLineString') GeoJSON
 *
 * @param {array} coords
 *  results form calcTraceToLineCoords
 * @return {object} out
 *  GeoJSON object
 *
 */
exports.makeLine = function(coords) {
    if(coords.length === 1) {
        return {
            type: 'LineString',
            coordinates: coords[0]
        };
    } else {
        return {
            type: 'MultiLineString',
            coordinates: coords
        };
    }
};

/**
 * Return a copy of a Polygon or MultiPolygon geometry with clockwise outer rings and counterclockwise holes.
 *
 * RFC 7946 section 3.1.6 asks for counterclockwise outer rings, but it also says that parsers must not reject other winding orders.
 * The `geo` subplot reads a clockwise outer ring as the polygon and a counterclockwise one as the rest of the globe.
 * The function rewinds each ring on its own, because one file can mix the two directions.
 * A ring is reversed only when two checks agree:
 * - Spherical area: read as clockwise, the ring alone covers more than a hemisphere (outer ring) or less (hole)
 * - Flat direction: the ring runs counterclockwise (outer ring) or clockwise (hole) on the plain [lon, lat] plane
 *
 * The spherical check alone flips a clockwise region that covers more than a hemisphere.
 * The flat check alone flips a clockwise ring that crosses the antimeridian.
 *
 * @param {object} geometry - A GeoJSON Polygon or MultiPolygon geometry. Open rings are permitted. The function does not mutate it.
 * @return {object} A new geometry. Rings that keep their direction share the array of the input.
 */
const rewindGeometry = (geometry) => {
    const HEMISPHERE = 2 * Math.PI;

    // Shoelace formula on [lon, lat]: positive for a counterclockwise ring.
    // The last edge wraps to the first point, so an open ring measures the same as a closed one.
    const flatSignedArea = (ring) => {
        let sum = 0;
        for (let i = 0; i < ring.length; i++) {
            const [x0, y0] = ring[i];
            const [x1, y1] = ring[(i + 1) % ring.length];
            sum += x0 * y1 - x1 * y0;
        }
        return sum / 2;
    };

    const rewindPolygon = (rings) =>
        rings.map((ring, i) => {
            const area = geoArea({ type: 'Polygon', coordinates: [ring] });
            const flatArea = flatSignedArea(ring);
            const reverse = i === 0 ? area > HEMISPHERE && flatArea > 0 : area < HEMISPHERE && flatArea < 0;
            return reverse ? ring.slice().reverse() : ring;
        });

    const coordinates =
        geometry.type === 'MultiPolygon'
            ? geometry.coordinates.map(rewindPolygon)
            : rewindPolygon(geometry.coordinates);

    return { ...geometry, coordinates };
};

exports.rewindGeometry = rewindGeometry;

/**
 * Make polygon ('Polygon' or 'MultiPolygon') GeoJSON
 *
 * @param {array} coords
 *  results form calcTraceToLineCoords
 * @return {object} out
 *  GeoJSON object, with closed rings that run clockwise as `rewindGeometry` describes
 */
exports.makePolygon = function(coords) {
    // GeoJSON rings end on their first point, and d3-geo drops the last point of a ring as that copy
    const closeRing = (ring) => {
        const first = ring[0];
        const last = ring[ring.length - 1];
        return ring.length > 1 && (first[0] !== last[0] || first[1] !== last[1]) ? [...ring, first] : ring;
    };

    if(coords.length === 1) {
        return rewindGeometry({
            type: 'Polygon',
            coordinates: [closeRing(coords[0])]
        });
    } else {
        var _coords = new Array(coords.length);

        for(var i = 0; i < coords.length; i++) {
            _coords[i] = [closeRing(coords[i])];
        }

        return rewindGeometry({
            type: 'MultiPolygon',
            coordinates: _coords
        });
    }
};

/**
 * Make blank GeoJSON
 *
 * @return {object}
 *  Blank GeoJSON object
 *
 */
exports.makeBlank = function() {
    return {
        type: 'Point',
        coordinates: []
    };
};
