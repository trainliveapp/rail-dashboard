import { getChatChannelColor, getChatChannelTextColor } from './chatChannelColors.js'

const withChannelColor = (channel) => {
  const themeColour = getChatChannelColor(channel.id).brandHex
  return {
    ...channel,
    themeColour,
    themeTextColour: getChatChannelTextColor(themeColour),
  }
}

const underground = (id, displayName, reportLineId, backgroundKey, aliases = []) => ({
  id: `underground_${id}`,
  displayName,
  type: "london",
  group: "underground",
  aliases: [id, ...aliases],
  backgroundKey,
  reportLineId,
});

export const MAIN_CHAT_CHANNELS = [
  underground("central", "Central Line", "central", "central"),
  underground("jubilee", "Jubilee Line", "jubilee", "jubilee"),
  underground("northern", "Northern Line", "northern", "northern"),
  underground("piccadilly", "Piccadilly Line", "piccadilly", "piccadilly"),
  underground("victoria", "Victoria Line", "victoria", "victoria"),
  underground("district", "District Line", "district", "district"),
  underground("circle", "Circle Line", "circle", "circle"),
  underground("hammersmith-and-city", "Hammersmith & City Line", "hammersmith-and-city", "hammersmith & city", ["hammersmith city"]),
  underground("metropolitan", "Metropolitan Line", "metropolitan", "metropolitan"),
  underground("bakerloo", "Bakerloo Line", "bakerloo", "bakerloo"),
  { id: "underground_waterloo_city", displayName: "Waterloo & City Line", type: "london", group: "underground", aliases: ["waterloo & city", "waterloo city"], backgroundKey: "waterloo & city" },
  { id: "london_underground", displayName: "London Underground", type: "london", group: "underground", aliases: ["underground", "tube"] },
  underground("elizabeth", "Elizabeth Line", "elizabeth", "elizabeth"),
  { id: "london_overground", displayName: "London Overground", type: "london", group: "london", aliases: ["overground"], reportLineId: "london-overground" },
  { id: "overground_liberty", displayName: "Liberty", type: "london", group: "overground", aliases: ["liberty line"] },
  { id: "overground_lioness", displayName: "Lioness", type: "london", group: "overground", aliases: ["lioness line"] },
  { id: "overground_mildmay", displayName: "Mildmay", type: "london", group: "overground", aliases: ["mildmay line"] },
  { id: "overground_suffragette", displayName: "Suffragette", type: "london", group: "overground", aliases: ["suffragette line"] },
  { id: "overground_weaver", displayName: "Weaver", type: "london", group: "overground", aliases: ["weaver line"] },
  { id: "overground_windrush", displayName: "Windrush", type: "london", group: "overground", aliases: ["windrush line"] },
  { id: "dlr", displayName: "DLR", type: "london", group: "london", aliases: ["docklands light railway"], reportLineId: "dlr" },
  { id: "london_trams", displayName: "London Trams", type: "london", group: "london", aliases: ["trams", "tramlink"], reportLineId: "tramlink" },
].map((channel, displayOrder) => withChannelColor({ ...channel, displayOrder }));

export const NATIONAL_RAIL_CHANNELS = [
  ["avanti_west_coast", "Avanti West Coast"],
  ["c2c", "c2c"],
  ["caledonian_sleeper", "Caledonian Sleeper"],
  ["chiltern_railways", "Chiltern Railways"],
  ["crosscountry", "CrossCountry"],
  ["east_midlands_railway", "East Midlands Railway"],
  ["gatwick_express", "Gatwick Express"],
  ["grand_central", "Grand Central"],
  ["great_northern", "Great Northern"],
  ["great_western_railway", "Great Western Railway"],
  ["greater_anglia", "Greater Anglia"],
  ["heathrow_express", "Heathrow Express"],
  ["hull_trains", "Hull Trains"],
  ["lner", "LNER"],
  ["london_northwestern_railway", "London Northwestern Railway"],
  ["lumo", "Lumo"],
  ["merseyrail", "Merseyrail"],
  ["northern", "Northern"],
  ["scotrail", "ScotRail"],
  ["south_western_railway", "South Western Railway"],
  ["southeastern", "Southeastern"],
  ["southern", "Southern"],
  ["stansted_express", "Stansted Express"],
  ["thameslink", "Thameslink"],
  ["transpennine_express", "TransPennine Express"],
  ["transport_for_wales", "Transport for Wales"],
  ["west_midlands_railway", "West Midlands Railway"],
].map(([key, displayName], displayOrder) => ({
  displayOrder,
  id: `national_rail_${key}`,
  type: "national",
  displayName,
  group: "nationalRail",
  backgroundKey: key == "great_western_railway" ? "great western railway" : undefined,
  aliases: displayName === "Great Western Railway"
    ? ["gwr"]
    : displayName === "South Western Railway"
      ? ["swr"]
      : displayName === "Northern"
        ? ["northern trains"]
        : [],
})).map(withChannelColor);

export const CHAT_CHANNELS = [...MAIN_CHAT_CHANNELS, ...NATIONAL_RAIL_CHANNELS];

export function getChatChannel(channelId) {
  return CHAT_CHANNELS.find((channel) => channel.id === channelId) || MAIN_CHAT_CHANNELS.find((channel) => channel.id === "underground_central");
}

export function channelIdFromLegacyLine(value) {
  const normalized = String(value || "").toLowerCase();
  return CHAT_CHANNELS.find((channel) =>
    channel.reportLineId === normalized ||
    channel.displayName.toLowerCase() === normalized ||
    channel.id === normalized
  )?.id || "underground_central";
}

export function normalizeChannelSearch(value) {
  return String(value || "").toLowerCase().trim().replace(/[^a-z0-9]/g, "");
}

export function searchChatChannels(query, channels = CHAT_CHANNELS) {
  const normalizedQuery = normalizeChannelSearch(query);
  if (!normalizedQuery) return [];
  return channels.filter((channel) =>
    [channel.displayName, ...(channel.aliases || [])]
      .some((value) => normalizeChannelSearch(value).includes(normalizedQuery))
  );
}
