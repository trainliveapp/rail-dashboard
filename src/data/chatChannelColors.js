const tflSource = {
  source: 'TfL Colour Standard, sections 3, 5 and 6; https://content.tfl.gov.uk/tfl-colour-standard.pdf (checked 2026-11-28)',
  verificationStatus: 'verified',
}

const tfl = (color) => ({ color, ...tflSource })
const unverified = {
  color: '#64748B',
  source: 'Operator digital identity not verified; neutral fallback used.',
  verificationStatus: 'unverified',
}

export const CHAT_CHANNEL_COLOR_REGISTRY = Object.freeze({
  underground_bakerloo: tfl('#B26300'),
  underground_central: tfl('#DC241F'),
  underground_circle: tfl('#FFC80A'),
  underground_district: tfl('#007D32'),
  'underground_hammersmith-and-city': tfl('#F589A6'),
  underground_jubilee: tfl('#838D93'),
  underground_metropolitan: tfl('#9B0058'),
  underground_northern: tfl('#000000'),
  underground_piccadilly: tfl('#0019A8'),
  underground_victoria: tfl('#039BE5'),
  underground_elizabeth: tfl('#60399E'),
  london_overground: tfl('#FA7B05'),
  dlr: tfl('#00AFAD'),
  london_trams: tfl('#5FB526'),
  national_rail_avanti_west_coast: unverified,
  national_rail_c2c: unverified,
  national_rail_caledonian_sleeper: unverified,
  national_rail_chiltern_railways: unverified,
  national_rail_crosscountry: unverified,
  national_rail_east_midlands_railway: unverified,
  national_rail_gatwick_express: unverified,
  national_rail_grand_central: unverified,
  national_rail_great_northern: unverified,
  national_rail_great_western_railway: unverified,
  national_rail_greater_anglia: unverified,
  national_rail_heathrow_express: unverified,
  national_rail_hull_trains: unverified,
  national_rail_lner: unverified,
  national_rail_london_northwestern_railway: unverified,
  national_rail_lumo: unverified,
  national_rail_merseyrail: unverified,
  national_rail_northern: unverified,
  national_rail_scotrail: unverified,
  national_rail_south_western_railway: unverified,
  national_rail_southeastern: unverified,
  national_rail_southern: unverified,
  national_rail_stansted_express: unverified,
  national_rail_thameslink: unverified,
  national_rail_transpennine_express: unverified,
  national_rail_transport_for_wales: unverified,
  national_rail_west_midlands_railway: unverified,
})

export function getChatChannelColor(channelId) {
  return CHAT_CHANNEL_COLOR_REGISTRY[channelId] || unverified
}

function relativeLuminance(hex) {
  const channels = hex.slice(1).match(/.{2}/g).map(value => parseInt(value, 16) / 255)
  const linear = channels.map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722
}

export function contrastRatio(first, second) {
  const luminances = [relativeLuminance(first), relativeLuminance(second)].sort((a, b) => b - a)
  return (luminances[0] + 0.05) / (luminances[1] + 0.05)
}

export function getChatChannelTextColor(backgroundColor) {
  return contrastRatio(backgroundColor, '#000000') >= contrastRatio(backgroundColor, '#FFFFFF')
    ? '#000000'
    : '#FFFFFF'
}
