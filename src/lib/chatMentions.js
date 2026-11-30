export function getChatMentionQuery(value, cursor = value.length) {
  const beforeCursor = value.slice(0, cursor)
  const match = /(^|[^A-Za-z0-9_])@([A-Za-z0-9]*)$/.exec(beforeCursor)
  if (!match) return null
  return {
    query: match[2],
    start: cursor - match[2].length - 1,
  }
}

export function getChatMentionSegments(value, participants) {
  const byHandle = new Map(
    participants
      .filter((participant) => participant?.handle)
      .map((participant) => [participant.handle.toLowerCase(), participant])
  )
  const segments = []
  const mentionPattern = /(^|[^A-Za-z0-9_])@([A-Za-z][A-Za-z0-9]{1,15})/g
  let lastIndex = 0
  let match

  while ((match = mentionPattern.exec(value))) {
    const mentionStart = match.index + match[1].length
    const participant = byHandle.get(match[2].toLowerCase())
    if (!participant) continue

    if (mentionStart > lastIndex) {
      segments.push({ type: 'text', value: value.slice(lastIndex, mentionStart) })
    }
    segments.push({
      type: 'mention',
      value: value.slice(mentionStart, mentionPattern.lastIndex),
      handle: participant.handle,
      colorToken: participant.colorToken,
    })
    lastIndex = mentionPattern.lastIndex
  }

  if (lastIndex < value.length) {
    segments.push({ type: 'text', value: value.slice(lastIndex) })
  }
  return segments
}
