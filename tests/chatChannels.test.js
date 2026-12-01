import test from 'node:test';
import assert from 'node:assert/strict';
import { MAIN_CHAT_CHANNELS, NATIONAL_RAIL_CHANNELS, CHAT_CHANNELS, getChatChannel, searchChatChannels } from '../src/data/chatChannels.js';
import { CHAT_CHANNEL_COLOR_REGISTRY, contrastRatio, getChatChannelColor, getChatChannelTextColor } from '../src/data/chatChannelColors.js';

test('London selector preserves the approved exact order', () => {
  assert.deepEqual(MAIN_CHAT_CHANNELS.map(c => c.displayName), [
    'Central Line', 'Jubilee Line',
    'Northern Line', 'Piccadilly Line', 'Victoria Line', 'District Line', 'Circle Line',
    'Hammersmith & City Line', 'Metropolitan Line', 'Bakerloo Line', 'Waterloo & City Line', 'London Underground', 'Elizabeth Line',
    'London Overground', 'Liberty', 'Lioness', 'Mildmay', 'Suffragette', 'Weaver', 'Windrush', 'DLR', 'London Trams',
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
    const textColor = getChatChannelTextColor(color.brandHex);
    assert.match(color.brandHex, /^#[0-9A-F]{6}$/i);
    assert.match(color.sourceUrl, /^https:\/\/\S+$/);
    assert.match(color.verificationDate, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(['verified', 'approval-required'].includes(color.verificationStatus));
    assert.ok(contrastRatio(color.brandHex, textColor) >= 4.5, `${channel.id} contrast is too low`);
    assert.equal(channel.themeColour, color.brandHex);
    assert.equal(channel.themeTextColour, textColor);
  }
});

test('TfL channel colours match the published Colour Standard values', () => {
  const expected = {
    underground_bakerloo: '#B26300',
    underground_central: '#DC241F',
    underground_circle: '#FFC80A',
    underground_district: '#007D32',
    'underground_hammersmith-and-city': '#F589A6',
    underground_jubilee: '#838D93',
    underground_metropolitan: '#9B0058',
    underground_northern: '#000000',
    underground_piccadilly: '#0019A8',
    underground_waterloo_city: '#76D0BD',
    london_underground: '#0019A8',
    underground_victoria: '#039BE5',
    underground_elizabeth: '#60399E',
    london_overground: '#FA7B05',
    overground_liberty: '#5D6061',
    overground_lioness: '#FAA61A',
    overground_mildmay: '#0077AD',
    overground_suffragette: '#5BBD72',
    overground_weaver: '#823A62',
    overground_windrush: '#ED1B00',
    dlr: '#00AFAD',
    london_trams: '#5FB526',
  };
  for (const [channelId, brandHex] of Object.entries(expected)) {
    const color = getChatChannelColor(channelId);
    assert.equal(color.brandHex, brandHex);
    assert.equal(color.verificationStatus, 'verified');
    assert.equal(color.sourceUrl, 'https://content.tfl.gov.uk/tfl-colour-standard.pdf');
  }
  assert.equal(getChatChannel('london_underground').displayName, 'London Underground');
  assert.equal(getChatChannel('underground_waterloo_city').themeColour, '#76D0BD');
  assert.equal(getChatChannel('london_overground').themeColour, '#FA7B05');
  assert.equal(getChatChannel('overground_liberty').themeColour, '#5D6061');
  assert.deepEqual(searchChatChannels('tube').map(channel => channel.id), ['london_underground']);
  assert.deepEqual(searchChatChannels('windrush line').map(channel => channel.id), ['overground_windrush']);
});

test('Hammersmith & City uses the approved TfL color with black text', () => {
  const channel = getChatChannel('underground_hammersmith-and-city');
  assert.equal(channel.themeColour, '#F589A6');
  assert.equal(channel.themeTextColour, '#000000');
  assert.equal(contrastRatio(channel.themeColour, channel.themeTextColour) >= 4.5, true);
});

test('National Rail candidates are mapped by stable ID and remain approval-gated', () => {
  const expectedCandidates = {
    national_rail_avanti_west_coast: '#004354',
    national_rail_c2c: '#E6007E',
    national_rail_caledonian_sleeper: '#003B4D',
    national_rail_chiltern_railways: '#00A9E0',
    national_rail_crosscountry: '#8E174A',
    national_rail_east_midlands_railway: '#702082',
    national_rail_gatwick_express: '#E31B23',
    national_rail_grand_central: '#F58220',
    national_rail_great_northern: '#633A87',
    national_rail_great_western_railway: '#0B2D27',
    national_rail_greater_anglia: '#D71920',
    national_rail_heathrow_express: '#692C91',
    national_rail_hull_trains: '#0085CA',
    national_rail_lner: '#CE2028',
    national_rail_london_northwestern_railway: '#00A88F',
    national_rail_lumo: '#009FE3',
    national_rail_merseyrail: '#FFCC00',
    national_rail_northern: '#004B87',
    national_rail_scotrail: '#002664',
    national_rail_south_western_railway: '#003B70',
    national_rail_southeastern: '#0057B8',
    national_rail_southern: '#00865C',
    national_rail_stansted_express: '#D22630',
    national_rail_thameslink: '#E83E90',
    national_rail_transpennine_express: '#00A4B5',
    national_rail_transport_for_wales: '#D52029',
    national_rail_west_midlands_railway: '#F58220',
  };
  for (const channel of NATIONAL_RAIL_CHANNELS) {
    const color = getChatChannelColor(channel.id);
    assert.equal(color.brandHex, expectedCandidates[channel.id]);
    assert.equal(color.verificationStatus, 'approval-required');
    assert.equal(color.sourceDate, '2026-11-29');
    assert.equal(color.verificationDate, '2026-12-01');
    assert.match(color.verificationNote, /inventory only, not this HEX/);
  }
});

test('missing channel color mappings fail explicitly', () => {
  assert.throws(() => getChatChannelColor('unknown_channel'), /Missing Chatter channel colour registry entry/);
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
