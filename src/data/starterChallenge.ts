import type { ChallengePayload } from '../types'
import { GENRE_BITS } from '../lib/genres'

/**
 * Curated default Scrobless challenge using verified playable iTunes track IDs
 * across Pop, Rock, Hip Hop, and EDM so the game works immediately out of the box
 * before pasting a Last.fm friend group.
 */
export const STARTER_CHALLENGE: ChallengePayload = {
  version: 1,
  name: 'Starter Mix',
  seed: 20261212,
  period: 'weeks12',
  cutoffTs: 1796601600,
  users: ['demo_pop', 'demo_rock', 'demo_hiphop', 'demo_edm'],
  tracks: [
    // Pop
    { id: 1762656732, genreMask: GENRE_BITS.pop, listenerMask: 0b0011 }, // Die With A Smile - Lady Gaga & Bruno Mars
    { id: 1499378607, genreMask: GENRE_BITS.pop | GENRE_BITS.edm, listenerMask: 0b1001 }, // Blinding Lights - The Weeknd
    { id: 1649434293, genreMask: GENRE_BITS.pop, listenerMask: 0b0001 }, // Anti-Hero - Taylor Swift
    { id: 1050204626, genreMask: GENRE_BITS.pop, listenerMask: 0b0011 }, // Photograph - Ed Sheeran
    { id: 576670459, genreMask: GENRE_BITS.pop, listenerMask: 0b0101 }, // Just the Way You Are - Bruno Mars
    { id: 1752214923, genreMask: GENRE_BITS.pop, listenerMask: 0b0001 }, // Espresso - Sabrina Carpenter
    { id: 1450695739, genreMask: GENRE_BITS.pop, listenerMask: 0b1001 }, // bad guy - Billie Eilish
    { id: 1538003843, genreMask: GENRE_BITS.pop | GENRE_BITS.edm, listenerMask: 0b1001 }, // Levitating - Dua Lipa
    { id: 1615585008, genreMask: GENRE_BITS.pop, listenerMask: 0b0011 }, // As It Was - Harry Styles
    { id: 1468058171, genreMask: GENRE_BITS.pop, listenerMask: 0b0001 }, // Cruel Summer - Taylor Swift

    // Rock
    { id: 1440891171, genreMask: GENRE_BITS.rock, listenerMask: 0b0011 }, // Mr. Brightside - The Killers
    { id: 6781024437, genreMask: GENRE_BITS.rock, listenerMask: 0b0110 }, // Bohemian Rhapsody - Queen
    { id: 1440783625, genreMask: GENRE_BITS.rock, listenerMask: 0b0010 }, // Smells Like Teen Spirit - Nirvana
    { id: 362133505, genreMask: GENRE_BITS.rock, listenerMask: 0b0010 }, // Everlong - Foo Fighters
    { id: 663097965, genreMask: GENRE_BITS.rock, listenerMask: 0b0011 }, // Do I Wanna Know? - Arctic Monkeys
    { id: 1533513537, genreMask: GENRE_BITS.rock, listenerMask: 0b0110 }, // Seven Nation Army - The White Stripes
    { id: 202272624, genreMask: GENRE_BITS.rock | GENRE_BITS.pop, listenerMask: 0b0011 }, // Dreams - Fleetwood Mac
    { id: 273714640, genreMask: GENRE_BITS.rock, listenerMask: 0b0010 }, // Chop Suey! - System Of A Down
    { id: 315844084, genreMask: GENRE_BITS.rock, listenerMask: 0b0010 }, // Take Me Out - Franz Ferdinand

    // Hip Hop
    { id: 1440882165, genreMask: GENRE_BITS.hiphop, listenerMask: 0b0100 }, // HUMBLE. - Kendrick Lamar
    { id: 1421658123, genreMask: GENRE_BITS.hiphop, listenerMask: 0b1100 }, // SICKO MODE - Travis Scott
    { id: 1440903439, genreMask: GENRE_BITS.hiphop, listenerMask: 0b0110 }, // Lose Yourself - Eminem
    { id: 1443160699, genreMask: GENRE_BITS.hiphop, listenerMask: 0b0100 }, // Runaway (feat. Pusha T) - Kanye West
    { id: 1781353929, genreMask: GENRE_BITS.hiphop, listenerMask: 0b0101 }, // Not Like Us - Kendrick Lamar
    { id: 1440871886, genreMask: GENRE_BITS.hiphop, listenerMask: 0b0100 }, // Alright - Kendrick Lamar
    { id: 1440860400, genreMask: GENRE_BITS.hiphop, listenerMask: 0b0100 }, // Money Trees - Kendrick Lamar
    { id: 1223060392, genreMask: GENRE_BITS.hiphop, listenerMask: 0b0100 }, // N.Y. State of Mind - Nas
    { id: 1771719335, genreMask: GENRE_BITS.hiphop | GENRE_BITS.rock, listenerMask: 0b0110 }, // Me and Your Mama - Childish Gambino
    { id: 1789446436, genreMask: GENRE_BITS.hiphop, listenerMask: 0b0101 }, // Like Him - Tyler, The Creator

    // EDM
    { id: 1440787349, genreMask: GENRE_BITS.edm, listenerMask: 0b1001 }, // Levels - Avicii
    { id: 697195462, genreMask: GENRE_BITS.edm, listenerMask: 0b1010 }, // One More Time - Daft Punk
    { id: 1813489559, genreMask: GENRE_BITS.edm, listenerMask: 0b1000 }, // Strobe - deadmau5
    { id: 693226464, genreMask: GENRE_BITS.edm | GENRE_BITS.pop, listenerMask: 0b1001 }, // Titanium - David Guetta & Sia
    { id: 1440861976, genreMask: GENRE_BITS.edm | GENRE_BITS.pop, listenerMask: 0b1001 }, // Clarity - Zedd & Foxes
    { id: 1674217008, genreMask: GENRE_BITS.edm | GENRE_BITS.rock, listenerMask: 0b1010 }, // Midnight City - M83
    { id: 1440862129, genreMask: GENRE_BITS.edm | GENRE_BITS.pop, listenerMask: 0b1001 }, // Latch - Disclosure & Sam Smith
    { id: 6800831452, genreMask: GENRE_BITS.edm, listenerMask: 0b1000 }, // Shelter - Porter Robinson & Madeon
    { id: 617154366, genreMask: GENRE_BITS.edm | GENRE_BITS.pop, listenerMask: 0b1111 }, // Get Lucky - Daft Punk
    { id: 338349243, genreMask: GENRE_BITS.edm, listenerMask: 0b1000 }, // Sandstorm - Darude
  ],
}
