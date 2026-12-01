const tflSource = {
  sourceUrl: 'https://content.tfl.gov.uk/tfl-colour-standard.pdf',
  verificationDate: '2026-11-29',
  verificationStatus: 'verified',
}

const tfl = (brandHex) => ({ brandHex, ...tflSource })
const nationalRailCandidate = (brandHex) => ({
  brandHex,
  sourceUrl: 'https://www.nationalrail.co.uk/travel-information/find-a-train-company/',
  sourceDate: '2026-11-29',
  verificationDate: '2026-12-01',
  verificationStatus: 'approval-required',
  verificationNote: 'National Rail directory verifies the operator inventory only, not this HEX. Official colour evidence and approval are still required before release.',
})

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
  underground_waterloo_city: tfl('#76D0BD'),
  london_underground: tfl('#0019A8'),
  underground_victoria: tfl('#039BE5'),
  underground_elizabeth: tfl('#60399E'),
  london_overground: tfl('#FA7B05'),
  overground_liberty: tfl('#5D6061'),
  overground_lioness: tfl('#FAA61A'),
  overground_mildmay: tfl('#0077AD'),
  overground_suffragette: tfl('#5BBD72'),
  overground_weaver: tfl('#823A62'),
  overground_windrush: tfl('#ED1B00'),
  dlr: tfl('#00AFAD'),
  london_trams: tfl('#5FB526'),
  national_rail_avanti_west_coast: nationalRailCandidate('#004354'),
  national_rail_c2c: nationalRailCandidate('#E6007E'),
  national_rail_caledonian_sleeper: nationalRailCandidate('#003B4D'),
  national_rail_chiltern_railways: nationalRailCandidate('#00A9E0'),
  national_rail_crosscountry: nationalRailCandidate('#8E174A'),
  national_rail_east_midlands_railway: nationalRailCandidate('#702082'),
  national_rail_gatwick_express: nationalRailCandidate('#E31B23'),
  national_rail_grand_central: nationalRailCandidate('#F58220'),
  national_rail_great_northern: nationalRailCandidate('#633A87'),
  national_rail_great_western_railway: nationalRailCandidate('#0B2D27'),
  national_rail_greater_anglia: nationalRailCandidate('#D71920'),
  national_rail_heathrow_express: nationalRailCandidate('#692C91'),
  national_rail_hull_trains: nationalRailCandidate('#0085CA'),
  national_rail_lner: nationalRailCandidate('#CE2028'),
  national_rail_london_northwestern_railway: nationalRailCandidate('#00A88F'),
  national_rail_lumo: nationalRailCandidate('#009FE3'),
  national_rail_merseyrail: nationalRailCandidate('#FFCC00'),
  national_rail_northern: nationalRailCandidate('#004B87'),
  national_rail_scotrail: nationalRailCandidate('#002664'),
  national_rail_south_western_railway: nationalRailCandidate('#003B70'),
  national_rail_southeastern: nationalRailCandidate('#0057B8'),
  national_rail_southern: nationalRailCandidate('#00865C'),
  national_rail_stansted_express: nationalRailCandidate('#D22630'),
  national_rail_thameslink: nationalRailCandidate('#E83E90'),
  national_rail_transpennine_express: nationalRailCandidate('#00A4B5'),
  national_rail_transport_for_wales: nationalRailCandidate('#D52029'),
  national_rail_west_midlands_railway: nationalRailCandidate('#F58220'),
})

export function getChatChannelColor(channelId) {
  const channelColor = CHAT_CHANNEL_COLOR_REGISTRY[channelId]
  if (!channelColor) {
    throw new Error(`Missing Chatter channel colour registry entry: ${channelId}`)
  }
  return channelColor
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
