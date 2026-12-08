import type { DialogueDef, FlagValue } from './types.ts';

/**
 * All story conversations. A dialogue id with "@anna" or "@sarang" overrides the base dialogue for that
 * player. {me} and {partner} are replaced with the player names.
 */
const list: DialogueDef[] = [
  // ------------------------------------------------------------------ Prologue
  // ------------------------------------------------------------------ NPC chats (memory-aware)
  {
    // Repeatable chat at Fatima's stall. Kindness builds trust slowly (the server caps how much chat
    // can earn per day); rudeness costs it and sours her mood (NPC_MEMORY.md acceptance 2).
    id: 'fatima_chat',
    lines: [
      { s: 'fatima', t: 'Arre, you. Busy evening. You want something or you’re just here to stare at my kheema?' },
      {
        s: 'fatima', t: 'Sit if you’re sitting.',
        choices: [
          { t: '"Your kheema pav is the best in Dadar, Aunty."', mem: { tag: 'gift', trust: 3 }, next: 2 },
          { t: '"Can I help with anything during the rush?"', mem: { tag: 'helped', trust: 4 }, next: 3 },
          { t: '"Your chai is too sweet and your prices are too high."', mem: { tag: 'insulted', trust: -15 }, next: 4 },
        ],
      },
      { s: 'fatima', t: 'Flattery! ...Okay, okay. Extra onions for you next time.', anim: 'laugh', end: true },
      { s: 'fatima', t: 'Wash those glasses then. Haan, like that. Good child.', anim: 'work', end: true },
      { s: 'fatima', t: 'Then go to the five-star hotel, madam-sir. Fatima doesn’t need your opinion.', anim: 'talk_angry', end: true },
    ],
  },

  // ------------------------------------------------------------------ City events (cityEvents.ts)
  {
    id: 'ev_directions',
    lines: [
      { s: 'ev', t: 'Excuse me! Sorry... which way to Siddhivinayak temple? Everyone points in a different direction.' },
      {
        s: 'ev', t: 'My phone died and my husband has the tickets.',
        choices: [
          { t: 'Walk her to the right road and show the way.', set: { ev: 'helped' }, next: 2 },
          { t: '"Sorry, I’m new here too."', set: { ev: 'ignored' }, next: 3 },
        ],
      },
      { s: 'ev', t: 'Thank you, beta! Mumbai people are so kind. I’ll tell everyone in Pune.', end: true },
      { s: 'ev', t: 'Arre, no problem. I’ll ask the chaiwala.', end: true },
    ],
  },
  {
    id: 'ev_shop_help',
    lines: [
      { s: 'ev', t: 'Oye, you! Strong arms? The tempo dropped twenty sacks of rice and my helper ran off to watch cricket.' },
      {
        s: 'ev', t: 'Ten minutes. Fifty rupees and a chai.',
        choices: [
          { t: 'Roll up your sleeves and carry the sacks.', set: { ev: 'helped' }, next: 2 },
          { t: '"Can’t right now."', set: { ev: 'ignored' }, next: 3 },
        ],
      },
      { s: 'ev', t: 'Shabaash! Here, fifty. Come by any time, I’ll remember your face.', end: true },
      { s: 'ev', t: 'Hmph. Young people these days.', end: true },
    ],
  },
  {
    id: 'ev_argument',
    lines: [
      { s: 'ev', t: 'Meter is broken, so I said ninety! Ninety! And this sahab wants to pay forty!' },
      {
        s: 'narrator', t: 'A small crowd is gathering. The passenger is red in the face.',
        choices: [
          { t: 'Step in: "Bhaiya, sixty-five, both of you lose a little. Done?"', set: { ev: 'calmed' }, next: 2 },
          { t: 'Back the passenger: "Broken meter is your problem."', set: { ev: 'sided' }, next: 3 },
          { t: 'Walk away. Not your fight.', set: { ev: 'left' }, next: 4 },
        ],
      },
      { s: 'ev', t: '...Sixty-five. Fine. Only because you asked nicely.', end: true },
      { s: 'ev', t: 'Wah. Everybody is a judge in this city.', end: true },
      { s: 'narrator', t: 'Behind you, the shouting starts again.', end: true },
    ],
  },
  {
    id: 'ev_musician',
    lines: [
      { s: 'narrator', t: 'An old man plays "Yeh Hai Bombay Meri Jaan" on a dented harmonium. A few people hum along.' },
      {
        s: 'ev', t: 'Ek aur? One more, for the young one?',
        choices: [
          { t: 'Drop ₹20 in his box.', set: { ev: 'tipped' }, money: -20, next: 2 },
          { t: 'Clap along and smile.', set: { ev: 'clapped' }, next: 3 },
        ],
      },
      { s: 'ev', t: 'Jeete raho! This city is hard, but songs make it softer.', end: true },
      { s: 'ev', t: 'Clapping is also payment, baba. God bless.', end: true },
    ],
  },
  {
    id: 'ev_follower',
    lines: [
      { s: 'narrator', t: 'The same man in a black jacket. You saw him outside the chawl yesterday, and at the station this morning.' },
      {
        s: 'narrator', t: 'He’s pretending to text, but his phone screen is dark.',
        choices: [
          { t: 'Walk straight up to him: "Are you following me?"', set: { ev: 'confronted' }, next: 2 },
          { t: 'Quietly take a photo of him.', set: { ev: 'photo' }, next: 3 },
          { t: 'Keep walking. Don’t look back.', set: { ev: 'ignored' }, next: 4 },
        ],
      },
      { s: 'ev', t: 'Following? Arre, it’s a free country. Say hello to the parcel for me.', end: true },
      { s: 'narrator', t: 'Click. A little blurry, but you can see the tattoo on his wrist: an anchor.', end: true },
      { s: 'narrator', t: 'When you glance at a shop window, he’s gone.', end: true },
    ],
  },

  // ------------------------------------------------------------------ Act 1: The Missing Package
  {
    id: 'package_found',
    lines: [
      { s: 'narrator', t: 'A brown parcel, taped twice over, sits against the chawl gate. No name. No address. Just "SHANTI NIWAS, ROOM ?" in marker.' },
      { s: 'partner', t: 'It was here when I came back from work. Kaka says it’s not his. Nobody on the floor ordered anything.' },
      { s: 'me', t: 'It’s heavy. And it smells like... diesel?' },
      {
        s: 'narrator', t: 'Down the lane, a black car idles with its lights off.',
        choices: [
          { t: 'Open it. We should know what’s at our door.', set: { package_choice: 'opened' }, next: 4 },
          { t: 'Leave it sealed. Not our business.', set: { package_choice: 'sealed' }, next: 6 },
          { t: 'Take it to Inspector Kadam tomorrow.', set: { package_choice: 'police' }, next: 7 },
        ],
      },
      { s: 'narrator', t: 'Inside: a phone wrapped in plastic, a ledger full of numbers, and a dock pass for Mazagaon with the photo scratched out.' },
      { s: 'partner', t: 'Put it back. Put it back exactly how it was. Now.', next: 8 },
      { s: 'partner', t: 'Fine. But I’m not sleeping tonight.', next: 8 },
      { s: 'partner', t: 'Kadam? The police? ...Okay. But we keep it in my room till morning.', next: 8 },
      { s: 'narrator', t: 'Footsteps. Two men are walking up from the black car.', end: true },
    ],
  },
  {
    id: 'package_men',
    lines: [
      { s: 'dock_men', t: 'Good evening. Our delivery boy left a parcel at the wrong building. Brown box. You’ve seen it?', anim: 'talk' },
      {
        s: 'dock_men', t: 'We’ll just take it and go. No trouble for anybody.',
        choices: [
          { t: 'Hand it over without a word.', set: { package_returned: true }, next: 2 },
          { t: '"What’s in it?"', set: { package_asked: true }, next: 3 },
          { t: '"We already gave it to the police."  (a lie)', set: { package_lied: true }, next: 4 },
        ],
      },
      { s: 'dock_men', t: 'Smart. Very smart. Mumbai likes smart people.', anim: 'laugh', next: 5 },
      { s: 'dock_men', t: 'Spare parts. For a boat. You ask a lot of questions for someone who lives in one room.', anim: 'talk_angry', next: 5 },
      { s: 'dock_men', t: '...Police. Achha. Then we’ll talk to the police. And maybe we’ll talk to you again.', anim: 'talk_angry', next: 5 },
      { s: 'narrator', t: 'One of them looks at both your faces for a long second. Then they’re gone, and the black car pulls away without its lights.', end: true },
    ],
  },
  {
    id: 'porter_csmt',
    lines: [
      { s: 'porter', t: 'Coolie, madam? Coolie? ...Arre, only one bag? Then you don’t need Shankar. But you look lost, so directions are free.', anim: 'talk' },
      { s: 'me', t: 'I need to get to Dadar. Someone said there’s a cheap place to stay there.' },
      { s: 'porter', t: 'Dadar! Easy. Don’t take a taxi, they’ll see your face and charge double. Take the local, slow train, any platform on this side.' },
      {
        s: 'porter', t: 'First buy a ticket on the phone. UTS app. Ten rupees. The TC at Byculla eats ticketless people for breakfast.',
        choices: [
          { t: 'Thank you, Shankar bhaiya. Here, for your help. (₹20)', money: -20, set: { tipped_porter: true }, next: 4 },
          { t: 'Thank you so much!', next: 5 },
        ],
      },
      { s: 'porter', t: 'Arre, no need... okay, okay. God bless. Mumbai will be good to you, I can tell.', anim: 'laugh', next: 6 },
      { s: 'porter', t: 'Hm. Polite girl. Mumbai needs more of those.', anim: 'shrug', next: 6 },
      { s: 'porter', t: 'At Dadar, ask for the chai boy outside the station. Chotu. That boy knows every room in Dadar.', end: true },
    ],
  },
  {
    id: 'chotu_intro',
    lines: [
      { s: 'chotu', t: 'Oye bhaiya! First time in Mumbai? I can tell. You\'re holding your bag like someone will steal it.', anim: 'laugh', only: 'sarang' },
      { s: 'chotu', t: 'Arre didi! First time in Mumbai? I can tell. You\'re looking at the trains like they\'ll eat you.', anim: 'laugh', only: 'anna' },
      { s: 'me', t: 'Is it that obvious?' },
      { s: 'chotu', t: 'Everybody is new once. I\'m Chotu. Platform one is my office. Cutting chai, ten rupees only. Best in Dadar.' },
      {
        s: 'chotu', t: 'You\'ll take one, na? First customer of the day is lucky for me.',
        choices: [
          { t: 'Give me one cutting chai. (₹10)', money: -10, set: { chotu_chai: true }, next: 5 },
          { t: 'Maybe later, Chotu.', next: 6 },
        ],
      },
      { s: 'chotu', t: 'Wah! Here, hot hot. Drink it before it gets cold. Bombay rule.', next: 7, anim: 'cheer' },
      { s: 'chotu', t: 'Okay okay, but you\'ll come back. Everybody comes back to Chotu.', next: 7, anim: 'shrug' },
      { s: 'chotu', t: 'Listen, one tip free: open that phone of yours. Mindicator app shows every local train. Without it, Mumbai will eat you alive.' },
      { s: 'chotu', t: 'And if you need a cheap room, go to Shanti Niwas chawl. Ask for Ramu Kaka. Tell him Chotu sent you!', end: true },
    ],
  },
  {
    id: 'kaka_room',
    lines: [
      { s: 'kaka', t: 'Haan? Who\'s there? ...Chotu sent you? That boy sends me every lost bird in Dadar.', anim: 'look_around' },
      { s: 'kaka', t: 'Thirty-one years I worked in the Kohinoor mill. When the mills closed, this chawl gave me a roof. Now I give others one.' },
      { s: 'me', t: 'Kaka, I need a room. I don\'t have much money yet, but I\'ll find work. I promise.' },
      { s: 'kaka', t: 'Everyone promises. Some even keep it.', anim: 'shrug' },
      { s: 'kaka', t: 'Six thousand a month. Room twelve, second floor. Common bathroom at the end. Water comes at six in the morning, so don\'t oversleep.' },
      {
        s: 'kaka', t: 'You pay me when you get your first salary. By the tenth day. Deal?',
        choices: [
          { t: 'Deal, Kaka. You won\'t regret it.', set: { kaka_trust: 1 } },
          { t: 'Ten days? That\'s very kind. Thank you.', set: { kaka_trust: 2 } },
        ],
      },
      { s: 'kaka', t: 'Good. Oh, and the room next to yours went to someone new today. Be nice. Mumbai is too big to have enemies next door.', anim: 'talk' },
      { s: 'narrator', t: 'Your room is on the second floor of Shanti Niwas. Rent: ₹6,000, due by Day 10.', end: true },
    ],
  },
  {
    id: 'kaka_room@anna',
    lines: [
      { s: 'kaka', t: 'A Malayali girl, alone, in a chawl in Dadar? Your father knows you\'re here, beta?', anim: 'look_around' },
      { s: 'me', t: 'He knows I\'m in Mumbai. He doesn\'t know where yet. Chotu at the station told me to find you.' },
      { s: 'kaka', t: 'Chotu. Of course. That boy sends me every lost bird in Dadar.', anim: 'laugh' },
      { s: 'kaka', t: 'Thirty-one years I worked in the Kohinoor mill. When the mills closed, this chawl gave me a roof. Now I give others one.' },
      {
        s: 'kaka', t: 'Six thousand a month. Room fourteen, second floor. Common bathroom at the end. Pay me by the tenth day. Deal?',
        choices: [
          { t: 'Deal. And thank you, Kaka.', set: { kaka_trust: 1 } },
          { t: 'Six thousand is a lot... but okay. Deal.', set: { kaka_trust: 0 } },
        ],
      },
      { s: 'kaka', t: 'The room next to yours went to a boy from Nashik today. Talks too much, but he has a good heart. Be nice.', anim: 'talk' },
      { s: 'narrator', t: 'Your room is on the second floor of Shanti Niwas. Rent: ₹6,000, due by Day 10.', end: true },
    ],
  },

  // ------------------------------------------------------------------ Act 1
  {
    id: 'aaji_first_call', phone: true,
    lines: [
      { s: 'aaji', t: 'Sarang? Bala, you reached? You ate something? You sound thin.' },
      { s: 'me', t: 'Aaji, it\'s a phone, how can I sound thin? I reached. I got a room. A good room.' },
      { s: 'aaji', t: 'Room is good. Food is better. Eat properly, don\'t eat only vada pav. And call me every Sunday.' },
      { s: 'me', t: 'Every Sunday, promise. Aaji, I\'ll make you proud.' },
      { s: 'aaji', t: 'You already did, bala. Now go. Mumbai doesn\'t wait for anybody.', end: true },
    ],
  },
  {
    id: 'papa_first_call', phone: true,
    lines: [
      { s: 'joseph', t: 'Anna. You reached? Your mother hasn\'t slept since you left.' },
      { s: 'me', t: 'I reached, Papa. I found a room in Dadar. I\'m fine. Tell Amma I\'m fine.' },
      { s: 'joseph', t: 'A room. In Mumbai. With strangers. Mathew\'s son is still asking about you, you know. Good family. Government job.' },
      {
        s: 'me', t: '...',
        choices: [
          { t: 'Papa, please. Give me three months. Just three.', set: { papa_deal: 'three_months' } },
          { t: 'I didn\'t come here to think about Mathew\'s son.', set: { papa_deal: 'defiant' } },
        ],
      },
      { s: 'joseph', t: 'Three months, Anna. After that, you come home. That is the deal.', end: true },
    ],
  },
  {
    id: 'vicky_meet',
    lines: [
      { s: 'vicky', t: 'Oye! You. Nashik wala! You\'ve been standing on that platform like it owes you money.', anim: 'laugh' },
      { s: 'me', t: 'Do I know you?' },
      { s: 'vicky', t: 'Vicky. Vikram Shetty. Nobody calls me Vikram except my mother and the police.', anim: 'talk' },
      { s: 'vicky', t: 'Delivery job, na? I can see the Zappy app on your phone. Look, those guys pay peanuts to new partners.' },
      { s: 'vicky', t: 'I know a supervisor. Two weeks with me and you\'ll be earning double. Mumbai is all about who you know, boss.' },
      {
        s: 'me', t: '...',
        choices: [
          { t: 'Why would you help a stranger?', next: 6 },
          { t: 'Double? I\'m in.', set: { vicky_trust: 2 }, next: 7 },
        ],
      },
      { s: 'vicky', t: 'Because one day you\'ll help me. That\'s how this city runs. Give and take, take and give.', anim: 'shrug', next: 7 },
      { s: 'vicky', t: 'Save my number. And next time, take the 8:14 Virar fast. Ladies\' compartment is the second one, so don\'t get beaten up.', end: true, anim: 'cheer' },
    ],
  },
  {
    id: 'vicky_meet@anna',
    lines: [
      { s: 'vicky', t: 'Excuse me madam, you dropped this. ...Just kidding. I wanted to say hi.', anim: 'laugh' },
      { s: 'me', t: 'That is the oldest line in the world.' },
      { s: 'vicky', t: 'Oldest lines are the best ones. Vicky. I know everyone in Dadar. You\'re Ramu Kaka\'s new tenant, na? The designer?' },
      {
        s: 'me', t: 'How do you know that?',
        choices: [
          { t: 'That\'s a little creepy, Vicky.', set: { vicky_trust: -1 } },
          { t: 'News travels fast here, huh?', set: { vicky_trust: 1 } },
        ],
      },
      { s: 'vicky', t: 'Dadar is a village with trains. If you ever need anything printed cheap, banners, visiting cards, tell me. I know a guy.', end: true, anim: 'talk' },
    ],
  },
  {
    id: 'fatima_meet',
    lines: [
      { s: 'fatima', t: 'Arre, stand properly in the line! ...Oh, you\'re new. Kaka\'s new tenant? He called me. He calls me about everyone.', anim: 'work' },
      { s: 'fatima', t: 'Twenty-two years this stall has been here. My husband started it. Now it\'s me, my kheema, and these useless hands.' },
      { s: 'fatima', t: 'My helper boy ran off to Dubai last week. Evening rush is killing me.' },
      {
        s: 'me', t: '...',
        choices: [
          { t: 'I can help in the evenings, Aunty.', set: { met_fatima: true, fatima_trust: 2 } },
          { t: 'If the pay is okay, I could help out.', set: { met_fatima: true, fatima_trust: 1 } },
        ],
      },
      { s: 'fatima', t: 'Three-fifty a night plus tips, six to ten. And you eat free. Don\'t drop my glasses.', anim: 'laugh' },
      { s: 'narrator', t: 'New job available in the Jobs app: Stall helper at Fatima Aunty\'s.', end: true },
    ],
  },
  {
    id: 'fatima_recipe',
    lines: [
      { s: 'fatima', t: 'You served well tonight. Not one glass broken. My husband would have liked you.', anim: 'talk' },
      { s: 'fatima', t: 'Come. I\'ll tell you a secret nobody in Dadar knows. The kheema needs patience, not masala.' },
      { s: 'fatima', t: 'Cook the onions till they cry. Then the meat. Then you wait. Whole Mumbai is in a hurry. Kheema is not.' },
      { s: 'narrator', t: 'You learned a recipe: Fatima\'s kheema pav. Cook it at home on your stove.', end: true },
    ],
  },
  {
    id: 'meera_call', phone: true,
    lines: [
      { s: 'meera', t: 'ANNA JOSEPH! You\'re in Mumbai and you didn\'t tell me? I saw your Insta story. Dadar station, really?' },
      { s: 'me', t: 'Meera! I wanted to settle first. I\'m looking for design work.' },
      { s: 'meera', t: 'Babe, I\'m an art director at Pixel & Paan now. Come to the café near Lower Parel station, I\'ll buy you coffee and sort your life out.', end: true },
    ],
  },
  {
    id: 'meera_cafe',
    lines: [
      { s: 'meera', t: 'Look at you! Same Anna from college, still carrying a sketchbook everywhere.', anim: 'laugh' },
      { s: 'meera', t: 'Okay, real talk. Agencies won\'t hire you without a Mumbai portfolio. But I can send you freelance gigs. Small clients, quick money.' },
      { s: 'me', t: 'Meera, that would be amazing. I owe you one.' },
      { s: 'meera', t: 'You owe me nothing. Just make me look good when I recommend you.', anim: 'talk' },
      { s: 'narrator', t: 'New job available: Freelance designer (Gigs app).', end: true },
    ],
  },
  {
    id: 'meera_cafe@sarang',
    lines: [
      { s: 'meera', t: 'You\'re the neighbour Anna keeps complaining about? The one who sings in the bathroom?', anim: 'laugh' },
      { s: 'me', t: 'I don\'t... okay, sometimes.' },
      { s: 'meera', t: 'I\'m Meera. If you know anyone who needs posters or a logo, send them to Anna. She\'s brilliant. Don\'t tell her I said that.', end: true },
    ],
  },
  {
    id: 'hafta',
    lines: [
      { s: 'bhau_man', t: 'Fatima bi. Bhau sends his greetings. First of the month, you know what that means.', anim: 'talk_angry' },
      { s: 'fatima', t: 'I paid last month. And the month before. This stall is barely running.' },
      { s: 'bhau_man', t: 'Five hundred, bi. Protection. Mumbai is a dangerous place for a widow alone.', anim: 'talk_angry' },
      {
        s: 'me', t: '...',
        choices: [
          { t: 'Leave her alone. Here\'s your ₹500. Go.', money: -500, set: { hafta: 'paid', fatima_trust: 3 } },
          { t: 'She\'s not paying. Get lost before I call the police.', set: { hafta: 'refused', bhau_angry: 1 } },
          { t: 'I know Vicky Shetty. Want me to call him?', set: { hafta: 'vicky', vicky_owed: 1 } },
        ],
      },
      { s: 'bhau_man', t: 'Okay, okay. Bhau will remember this. He remembers everything.', anim: 'shrug', end: true },
    ],
  },
  {
    id: 'hafta_after',
    lines: [
      { s: 'fatima', t: 'You shouldn\'t have done that, beta. Bhau is not a man you want to know your name.' },
      { s: 'fatima', t: '...But thank you. Nobody has stood here with me in a long time.', anim: 'talk', end: true },
    ],
  },
  {
    id: 'terrace',
    lines: [
      { s: 'narrator', t: 'The chawl terrace. Clothes drying on the lines, the 9:20 slow rattling past, and the whole of Dadar glowing orange.' },
      { s: 'partner', t: 'You know what I miss most? Silence. Kochi has silence. Here even the crows honk.', only: 'sarang' },
      { s: 'partner', t: 'Can I tell you something? I\'ve never been this scared, and this happy, at the same time.', only: 'anna' },
      { s: 'me', t: 'Ten days ago I didn\'t know anybody in this city. Now I have a room, a job, and a terrace neighbour.' },
      { s: 'partner', t: 'And a neighbour who steals your bathroom slot.' },
      { s: 'me', t: 'That was one time!' },
      {
        s: 'narrator', t: 'The two of you sit for a while, saying nothing, watching the trains.',
        choices: [
          { t: '"Let\'s make a deal. Whoever makes it big first buys the other a car."', set: { terrace_pact: 'car' } },
          { t: '"Let\'s promise to always have each other\'s back in this city."', set: { terrace_pact: 'backs' } },
        ],
      },
      { s: 'narrator', t: 'Something small and important changed tonight.', end: true },
    ],
  },
  {
    id: 'aaji_sick', phone: true,
    lines: [
      { s: 'narrator', t: 'An unknown number from Nashik.' },
      { s: 'neighbour', t: 'Sarang? This is Patil kaki from next door. Don\'t panic, okay? Your Aaji fainted in the field this morning.' },
      { s: 'neighbour', t: 'The doctor says it\'s her heart. She needs an operation in the district hospital. They are asking twenty thousand.' },
      { s: 'me', t: 'Twenty thousand... Tell her I\'m coming. No, tell her I\'ll send the money. Tell her not to worry.' },
      { s: 'narrator', t: 'Sarang needs to send ₹20,000 home for Aaji\'s operation.', end: true },
    ],
  },
  {
    id: 'papa_ultimatum', phone: true,
    lines: [
      { s: 'joseph', t: 'Anna. Your Amma showed me your designs on that Instagram. The tea poster.' },
      { s: 'joseph', t: '...It was good. Very good.' },
      { s: 'me', t: 'Papa?' },
      { s: 'joseph', t: 'Doesn\'t change anything. Three months. But... send me the link again. Your Amma wants to show the church people.', end: true },
    ],
  },

  // ------------------------------------------------------------------ Act 2
  {
    id: 'office_interview',
    lines: [
      { s: 'clerk_hr', t: 'Sit. You\'re here for the data entry post? Typing speed?', anim: 'sit_table' },
      {
        s: 'me', t: '...',
        choices: [
          { t: '"Forty words a minute. Fifty if the coffee is good."', set: { office_interview_passed: true } },
          { t: '"I\'m a fast learner. Give me one week."', set: { office_interview_passed: true } },
        ],
      },
      { s: 'clerk_hr', t: 'Ten-thirty sharp, Monday to Friday. Late three times and you\'re out. Nine hundred a day. Welcome to Kamala Mills.' },
      { s: 'narrator', t: 'New job available: Data entry clerk (weekdays, 10 AM to 6 PM).', end: true },
    ],
  },
  {
    id: 'vadapav_plan',
    lines: [
      { s: 'kaka', t: 'A vada pav cart? Every second man in Dadar has a vada pav cart.', anim: 'laugh' },
      { s: 'me', t: 'Not like mine, Kaka. Nashik-style, with green chutney like Aaji makes, and a little cheese one for college kids.' },
      { s: 'kaka', t: 'Hmm. A cart costs fifteen thousand. The licence another five, if the BMC man is in a good mood.' },
      { s: 'kaka', t: 'Save twenty-five thousand and I\'ll introduce you to the cart maker in Parel. He owes me a favour from the mill days.', end: true },
    ],
  },
  {
    id: 'pitch_night',
    lines: [
      { s: 'meera', t: 'Anna, the Kesari Chai people want a full campaign. Can you do concepts by tonight? I\'ll present them, you know how clients are with freelancers.' },
      { s: 'me', t: 'Tonight? ...Okay. For you, okay.' },
      { s: 'narrator', t: 'Anna stays up all night drawing chai cups, rain, local trains and grandmothers. It\'s the best work she\'s ever done.' },
      { s: 'narrator', t: 'Two days later, a photo on LinkedIn: "Proud to have led the Kesari Chai campaign — Meera Iyer, Art Director." Not one mention of Anna.', end: true },
    ],
  },
  {
    id: 'pitch_confront',
    lines: [
      { s: 'meera', t: 'Anna, don\'t make that face. It\'s how agencies work. Freelancers don\'t get credit, they get paid.', anim: 'shrug' },
      {
        s: 'me', t: '...',
        choices: [
          { t: '"You didn\'t even pay me, Meera."', set: { meera_betrayal: 'confronted' } },
          { t: '"I trusted you." (walk away)', set: { meera_betrayal: 'walked' } },
        ],
      },
      { s: 'meera', t: 'I\'ll... I\'ll transfer something. Look, I have a meeting.', end: true },
    ],
  },
  {
    id: 'aaji_thanks', phone: true,
    lines: [
      { s: 'aaji', t: 'Bala... the doctor says I\'ll be dancing at your wedding. Who told you to send so much money?' },
      { s: 'me', t: 'Aaji, you\'re the only family I have. Rest. Please.' },
      { s: 'aaji', t: 'You know your Ajoba also went to Mumbai, in seventy-two. He came back with nothing but stories. You\'ll come back with more.', end: true },
    ],
  },
  {
    id: 'vicky_favour',
    lines: [
      { s: 'vicky', t: 'Boss! My man! I need one tiny favour. My Zappy ID got blocked, some nonsense complaint. Lend me yours for one day?', anim: 'talk' },
      { s: 'vicky', t: 'One day! I\'ll do your deliveries, you rest, I keep the tips, you keep the pay. Win-win.' },
      {
        s: 'me', t: '...',
        choices: [
          { t: '"One day, Vicky. Don\'t mess it up."', set: { lent_id: true, vicky_trust: 3 } },
          { t: '"Sorry, yaar. That ID is my whole income."', set: { lent_id: false, vicky_trust: -1 } },
        ],
      },
      { s: 'vicky', t: 'You\'re a true friend, boss. I won\'t forget this.', end: true, anim: 'cheer' },
    ],
  },
];

export const DIALOGUES: Record<string, DialogueDef> = Object.fromEntries(list.map((d) => [d.id, d]));

/** Speakers that aren't placed NPCs (phone callers etc.). */
export const SPEAKER_NAMES: Record<string, string> = {
  aaji: 'Aaji',
  joseph: 'Papa',
  neighbour: 'Patil Kaki',
  narrator: '',
};

export function dialogueFor(id: string, player: string): DialogueDef | undefined {
  return DIALOGUES[`${id}@${player}`] ?? DIALOGUES[id];
}

/**
 * Everything a dialogue's choices can grant (all player variants together). The server accepts a
 * client's reported flags, money and memory effects only if they match this (the server decides).
 */
export interface DialogueEffects {
  flags: Map<string, Set<FlagValue>>;
  /** Every total of choice money a run through the dialogue could add up to. */
  money: Set<number>;
  /** Declared memory effects, as JSON. */
  mem: Set<string>;
}

export interface DialogueTrust {
  /** Sum of `trust` on the choices that were picked. */
  delta: number;
  /** One of the picked choices was a `big` decision. */
  big: boolean;
  /** One key per trust-bearing choice picked (for applying each only once). */
  keys: string[];
}

/**
 * Trust effects of the choices a player reported for a dialogue, read from the dialogue table and
 * never from the client (rule E9). A choice is recognised by its `set` flags all being among the
 * reported choices, which is why a choice with `trust` or `big` must set a flag.
 */
export function dialogueTrust(id: string, me: string, choices: Record<string, FlagValue>): DialogueTrust {
  const out: DialogueTrust = { delta: 0, big: false, keys: [] };
  const d = DIALOGUES[`${id}@${me}`] ?? DIALOGUES[id];
  for (const line of d?.lines ?? []) {
    for (const c of line.choices ?? []) {
      if (c.trust == null && !c.big) continue;
      const set = Object.entries(c.set ?? {});
      if (!set.length || !set.every(([k, v]) => choices[k] === v)) continue;
      out.delta += c.trust ?? 0;
      if (c.big) out.big = true;
      out.keys.push(set.map(([k, v]) => `${k}=${v}`).join('&'));
    }
  }
  return out;
}

const effectsCache = new Map<string, DialogueEffects>();

export function dialogueEffects(id: string): DialogueEffects {
  let fx = effectsCache.get(id);
  if (fx) return fx;
  fx = { flags: new Map(), money: new Set([0]), mem: new Set() };
  const amounts: number[] = [];
  for (const d of [DIALOGUES[id], DIALOGUES[`${id}@sarang`], DIALOGUES[`${id}@anna`]]) {
    for (const line of d?.lines ?? []) {
      for (const c of line.choices ?? []) {
        for (const [k, v] of Object.entries(c.set ?? {})) {
          if (!fx.flags.has(k)) fx.flags.set(k, new Set());
          fx.flags.get(k)!.add(v);
        }
        if (c.money) amounts.push(c.money);
        if (c.mem) fx.mem.add(JSON.stringify(c.mem));
      }
    }
  }
  // Subset sums of choice amounts (dialogues have only a handful of priced choices).
  for (const a of amounts.slice(0, 12)) for (const m of [...fx.money]) fx.money.add(m + a);
  effectsCache.set(id, fx);
  return fx;
}
