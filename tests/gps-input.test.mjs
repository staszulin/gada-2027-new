import test from 'node:test';
import assert from 'node:assert/strict';
import {parseGpsPoint, isShortMapsLink} from '../src/gpsInput.ts';
test('plain decimal pair, with spaces and a trailing full stop',()=>{
 assert.equal(parseGpsPoint('32.06969, 34.86561'),'32.06969, 34.86561');
 assert.equal(parseGpsPoint('  32.06969 ,34.86561. '),'32.06969, 34.86561');
 assert.equal(parseGpsPoint('32.06969 34.86561'),'32.06969, 34.86561');
});
test('degrees, minutes and seconds from Google Maps',()=>{
 assert.equal(parseGpsPoint(`32°04'10.9"N 34°51'56.2"E`),'32.069694, 34.865611');
 assert.equal(parseGpsPoint(`32°04′10.9″N 34°51′56.2″E.`),'32.069694, 34.865611');
});
test('full Google Maps links',()=>{
 assert.equal(parseGpsPoint('https://www.google.com/maps/place/x/@32.0697,34.8656,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d32.06969!4d34.86561'),'32.06969, 34.86561');
 assert.equal(parseGpsPoint('https://www.google.com/maps/@32.0697,34.8656,17z'),'32.0697, 34.8656');
 assert.equal(parseGpsPoint('https://maps.google.com/?q=32.06969,34.86561'),'32.06969, 34.86561');
 assert.equal(parseGpsPoint('https://waze.com/ul?ll=32.06969%2C34.86561&navigate=yes'),'32.06969, 34.86561');
});
test('outside Israel or nonsense is refused',()=>{
 assert.equal(parseGpsPoint('40.7128, -74.0060'),null);
 assert.equal(parseGpsPoint('הרצל 5'),null);
 assert.equal(parseGpsPoint(''),null);
 assert.equal(parseGpsPoint('https://maps.app.goo.gl/AbCdEf123'),null);
 assert.equal(isShortMapsLink('https://maps.app.goo.gl/AbCdEf123'),true);
});
