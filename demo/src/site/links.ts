export const project = 'https://wotathon.nosfabrica.com/projects/nostr-veil'
export const featureVideo = 'https://drive.proton.me/urls/46XKFYWNDW#nmEHJkuM4JwM'
export const github = 'https://github.com/forgesworn/nostr-veil'
export const portable = import.meta.env.MODE === 'portable'
export const site = portable ? 'https://veil.forgesworn.dev/' : './'

// The workshop and original newsroom open online from the single-file edition.
export function destinationLink(path: string) {
  const online = portable && (path === '?demo' || path === '?workshop')
  return { online, href: online ? site + path : path }
}
