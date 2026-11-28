import test from 'node:test';
import assert from 'node:assert/strict';
import { MAIN_CHAT_CHANNELS, NATIONAL_RAIL_CHANNELS, CHAT_CHANNELS, getChatChannel, searchChatChannels } from '../src/data/chatChannels.js';
import { CHAT_CHANNEL_COLOR_REGISTRY, contrastRatio, getChatChannelColor, getChatChannelTextColor } from '../src/data/chatChannelColors.js';

test('London selector preserves the approved exact order', () => {
  assert.deepEqual(MAIN_CHAT_CHANNELS.map(c => c.displayName), [
    'Central Line', 'Jubilee Line',
    'Northern Line', 'Piccadilly Line', 'Victoria Line', 'District Line', 'Circle Line',
    'Hammersmith & City Line', 'Metropolitan Line', 'Bakerloo Line', 'Elizabeth Line', 'London Overground', 'DLR', 'London Trams',
  ]);
});

test('National Rail contains the approved 27 passenger channels alphabetically', () => {
  const names = NATIONAL_RAIL_CHANNELS.map(c => c.displayName);
  assert.equal(names.length, 27);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, 'en')));
  assert.equal(names.includes('London Overground'), false);
  assert.equal(names.includes('Elizabeth Line'), false);
  assert.equal(getChatChannel('national_rail_great_western_railway').displayName, 'Great Western Railway');
  assert.equal(getChatChannel('national_rail_south_western_railway').displayName, 'South Western Railway');
});

test('channels have unique storage keys and distinct Northern identities', () => {
  assert.equal(new Set(CHAT_CHANNELS.map(c => c.id)).size, CHAT_CHANNELS.length);
  assert.equal(getChatChannel('national_rail_northern').displayName, 'Northern');
  assert.equal(getChatChannel('underground_northern').displayName, 'Northern Line');
  assert.equal(getChatChannel('unknown').id, 'underground_central');
  const channel = getChatChannel('national_rail_great_western_railway');
  const id = channel.id;
  const name = channel.displayName;
  channel.displayName = 'GWR';
  assert.equal(channel.id, id);
  channel.displayName = name;
});

test('every existing channel has a stable, sourced color entry and readable header text', () => {
  assert.deepEqual(
    Object.keys(CHAT_CHANNEL_COLOR_REGISTRY).sort(),
    CHAT_CHANNELS.map(channel => channel.id).sort(),
  );
  for (const channel of CHAT_CHANNELS) {
    const color = getChatChannelColor(channel.id);
    const textColor = getChatChannelTextColor(color.color);
    assert.match(color.color, /^#[0-9A-F]{6}$/i);
    assert.ok(color.source);
    assert.ok(['verified', 'unverified'].includes(color.verificationStatus));
    assert.ok(contrastRatio(color.color, textColor) >= 4.5, `${channel.id} contrast is too low`);
    assert.equal(channel.themeColour, color.color);
    assert.equal(channel.themeTextColour, textColor);
  }
});

test('Hammersmith & City uses the approved TfL color with black text', () => {
  const channel = getChatChannel('underground_hammersmith-and-city');
  assert.equal(channel.themeColour, '#F589A6');
  assert.equal(channel.themeTextColour, '#000000');
  assert.equal(contrastRatio(channel.themeColour, channel.themeTextColour) >= 4.5, true);
});

test('unverified National Rail operator colors use the neutral fallback', () => {
  for (const channel of NATIONAL_RAIL_CHANNELS) {
    const color = getChatChannelColor(channel.id);
    assert.equal(color.color, '#64748B');
    assert.equal(color.verificationStatus, 'unverified');
  }
});

test('search finds operator aliases across all channels and normalizes input', () => {
  for (const [query, expected] of [
    [' GWr ', 'national_rail_great_western_railway'],
    ['s.w.r', 'national_rail_south_western_railway'],
    ['Thameslink', 'national_rail_thameslink'], ['DLR', 'dlr'], ['lner', 'national_rail_lner'],
  ]) assert.deepEqual(searchChatChannels(query).map(c => c.id), [expected]);
  const northern = searchChatChannels('Northern').map(c => c.id);
  assert.ok(northern.includes('underground_northern'));
  assert.ok(northern.includes('national_rail_northern'));
  for (const channel of NATIONAL_RAIL_CHANNELS) assert.ok(searchChatChannels(channel.displayName).includes(channel));
  assert.deepEqual(searchChatChannels('no such channel'), []);
  assert.deepEqual(searchChatChannels('   '), []);
});
