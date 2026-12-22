/* seed.js — bundled playlist definitions (metadata only, no audio).
   Each entry becomes a playlist row. Rows without a matching imported audio
   file stay as "Add file" placeholders; tapping one opens the file picker
   and attaches the user's own copy to that slot. Importing audio also
   auto-matches placeholders by title/artist. */

export const SEED_PLAYLISTS = [
  {
    id: 'coffeflavored',
    name: 'coffeeflavored (placeholderList)',
    entries: [
      { title: 'FREAK IN YOU (Sped Up)', artist: 'PARTYNEXTDOOR', explicit: true },
      { title: 'Hotel Lobby', artist: 'PARTYNEXTDOOR' },
      { title: 'routine rogue feat. partynextdoor, ty dolla $ign', artist: 'valid', favorite: true },
      { title: 'Sad Girl', artist: 'Lana Del Rey' },
      { title: 'Her Way', artist: 'PARTYNEXTDOOR' },
      { title: 'Ultraviolence', artist: 'Lana Del Rey' },
      { title: 'House of Ballons / Glass Table Girls', artist: 'The Weeknd', explicit: true },
      { title: 'Loveeeeeee Song', artist: 'Rihanna' },
      { title: 'West Coast', artist: 'Lana Del Rey' },
      { title: 'Clementine', artist: 'Hanni' },
      { title: 'art deco', artist: 'lana del rey' },
      { title: 'Rich Nigga Shit (ft. Future) feat. 21 Savage, Metro Boomin, Young Thug', artist: '21', explicit: true },
      { title: 'Brooklyn Baby', artist: 'Lana Del Rey', explicit: true },
      { title: 'Girl you loud (slightly slowed) feat. Tyga', artist: 'Chris Brown' },
      { title: 'Sorrows', artist: 'Bryson tiller' },
      { title: 'Right My Wrongs', artist: 'Bryson Tiller' },
      { title: 'Or Nah feat. The Weeknd, Wiz Khalifa, DJ Mustard', artist: 'Ty Dolla $ign', explicit: true },
      { title: 'Right Here feat. Drake', artist: 'Justin Bieber' },
      { title: 'The Hills', artist: 'The Weeknd', explicit: true },
      { title: 'streets x needed me', artist: 'hanami - remix' },
      { title: 'Love Lee - Haerin (Cover)', artist: 'Kang Haerin' },
      { title: 'I Love You 3000 - Minji (Cover)', artist: 'Kim Minji' },
      { title: 'Lucky - Hanni (Cover) feat. Lee Mu Jin', artist: 'Hanni Pham', favorite: true },
      { title: 'House of cards (full length edition)', artist: 'BTS (방탄소년단)' },
      { title: 'Best Part - Hanni (Cover)', artist: 'Hanni Pham' },
      { title: 'Once in a moon - Hanni (Cover)', artist: 'Hanni Pham' },
      { title: 'Dive - Hanni (Cover)', artist: 'Hanni Pham', favorite: true },
      { title: 'War-r Hanni cover (w/ original beat)', artist: 'Hanni' },
      { title: 'Bubble Gum', artist: 'NewJeans' },
      { title: 'Summertime Sadness', artist: 'Lana Del Rey' },
      { title: 'Say Yes To Heaven', artist: 'Lana Del Rey' },
      { title: 'Pretty When You Cry', artist: 'Lana Del Rey - Topic' },
      { title: 'Blue Jeans - Demo', artist: 'Lana Del Rey' },
      { title: 'Doin\'Time', artist: 'Lana Del Rey' },
      { title: 'Trash Magic', artist: 'Lana Del Rey' },
      { title: 'Meet Me In The Pale Moonlight', artist: 'Lana Del Rey' },
      { title: 'Diet Mountain Dew', artist: 'Lana Del Rey', explicit: true },
    ],
  },
];
