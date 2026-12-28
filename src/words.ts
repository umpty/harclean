const common = `
about access account accounts action actions activate active activity add added address addresses admin
advanced after agent agents alert alerts algorithm alias all allow allowed alpha amount analytics android
anonymous answer answers api apis app application applications apply approve archive archived area args
array article articles asset assets assign attachment attachments attempt attr attribute attributes audio
audit auth authenticate authentication author authorize authorized auto autocomplete available avatar
back background backup badge balance banner bar base basic batch beacon before beta billing binary bind
block blocked blog board body bookmark bookmarks boolean bootstrap bot bottom box branch brand browse
browser bucket buffer build builder bulk bundle business button bytes cache cached calendar call callback
camera cancel canceled capabilities captcha card cards cart case catalog categories category cdn center
certificate challenge change changes channel channels charge chart charts chat check checkin checkout
child children choice choices chunk chunks city class classes clean clear click client clients clip clock
clone close closed cloud cluster code codes collapse collection collections color colors column columns
comment comments commit common company compare complete completed component components compose config
configuration configure confirm confirmation connect connection connections consent console contact
contacts container content contents context control controller cookie cookies copy core count counter
country coupon cover create created creator credential credentials crop css csv current custom customer
customers daily dark dashboard data database date dates day days debug default defaults delete deleted
delivery demo deny dependencies deploy deployment description design desktop destination detail details
detect detection developer developers device devices diagnostics dialog diff digest direct directory
disable disabled discard discount discover dismiss display distance dns doc docs document documents domain
domains done down download downloads draft drag driver drop dropdown duration dynamic edit editor effect
element elements email emails embed emoji empty enable enabled encode encoding end endpoint engine enter
entities entity entries entry env environment error errors escape event events example examples exchange
exclude execute exists exit expand experiment experiments expire expired expires export express extension
extensions external extra fail failed failure favicon favorite favorites feature features fee feed feedback
fetch field fields file files filter filters find finish first fix flag flags flash flow focus folder
folders follow followers following font fonts footer for force form format forms forward frame frames free
friend friends from front full function functions gallery gateway general generate generated geo get gift
git global goal goals graph graphql grid group groups guest guide hash head header headers health heartbeat
height help helper hidden hide high highlight history home hook hooks host hosts hour hours html http https
hub icon icons id identity idle image images import in inbox include index info init initial input insert
inspect install installed instance integration integrations interface internal intl invalid invite invites
invoice invoices is item items job jobs join json key keys keyword keywords kind label labels landing lang
language languages last latency latest launch layer layout lazy leaderboard learn legal length level
levels lib library license licenses light like likes limit line link links list lists live load loading
local locale localization location lock locked log login logo logout logs long lookup loop low mail main
maintenance manage manager manifest map maps market marketplace markup mask master match max media
member members memory menu merge message messages meta metadata method methods metric metrics micro
middleware migrate migration min mini minimal mirror misc mobile mock mode model models moderate modify
module modules monitor month monthly more move movie movies multi mute name names native nav navigation
network new news newsletter next no node nodes none normal note notes notice notification notifications
notify now null number numbers oauth object objects offer offers office offline offset ok old on once
online open openid operation operations option options order orders org organization organizations origin
original other out outbox output overview owner owners package packages page pages paginate pagination
panel parent parse partial partner partners pass password patch path paths pattern pause pay payload
payment payments pending people per performance permission permissions person personal phone photo
photos pick picture pin ping pipeline pixel place plan plans platform play player playlist plugin plugins
point points policy poll pool popup port portal post posts power preference preferences prefs premium
prepare present press preview previous price pricing primary print privacy private pro problem process
processing product products profile profiles program progress project projects promo promote promotion
prompt properties property protect protected provider providers proxy public publish published pull
purchase push query question questions queue quick quota quote random range rank rate rating ratings raw
read ready realtime reason recent recommend recommendations record records recover recovery redirect
reduce ref refresh refs region register registration reject related release releases reload remember
remind reminder remote remove rename render repeat replace replies reply report reports repo repos
repositories repository request requests require required reset resize resolve resource resources
response responses restart restore result results resume retry return review reviews revoke rewrite right
role roles room rooms root route router routes row rows rss rule rules run runtime safe sales sample
sandbox save saved scale scan schedule schema scheme scope score scores screen script scripts scroll
search seasons second secondary secret secrets section sections secure security seen select selected
selection self send sent seo sequence server servers service services session sessions set settings setup
share shared sharing shell shipping shop short show sidebar sign signal signature signin signout signup
similar simple single site sites size skip slack slide slider slug small smart snapshot social socket
soft sort source sources space spaces spam speed spinner split sponsor sponsors sprite stable stack stage
standard star stars start started starter state states static statistics stats status step steps stock
stop storage store stores stream streams string strings studio style styles sub subject submit subscribe
subscriber subscribers subscription subscriptions success suggest suggestions summary support supported
survey swagger switch sync system tab table tables tabs tag tags target task tasks team teams template
templates temporary terms test testing tests text theme themes thread threads thumb thumbnail thumbnails
tick ticket tickets time timeline timeout timer times timestamp timezone tip tips title to toast today
toggle token tokens tool toolbar tools top topic topics total touch track tracker tracking traffic
transaction transactions transfer transform translate translation translations trash tree trending trial
trigger true trust try tutorial type types ui unauthorized undo unique unit units unknown unlock unread
unsubscribe up update updated updates upgrade upload uploads uri url usage use used user users util utils
uuid valid validate validation value values variable variables variant vendor verify version versions
vertical video videos view views visibility visit visitor visitors vote votes wait wake wallet warning
warnings watch wave web webhook webhooks website week weekly welcome whoami widget widgets width wiki
window windows wishlist with within without work worker workers workflow workflows workspace workspaces
wrap write wrong xml year yearly zone zones zoom
`;

const extra = `
abort accept acl age allowlist anchor annotation append asc autosave axis bad beginning blob body bounds
breadcrumb brief bump bytes cached canvas capture cdata child clipboard collapse commerce conversation
conversion cors crash csrf cursor dark deep desc diagnostic dimension dir disconnect discover dispatch
dist done downstream dto dump duplicate ease egress emit ended enum eta etag eval expression fallback
feedback fetch fetched fingerprint fixture flush fold forbidden format frequency gap gone granted guard
handler handle handshake headline heading heap hint hit hover href ignore impression inbound incident
indicator inline insight insights interval inventory ip item json keepalive keyboard kit lag layer
lifecycle lint list locked logger longpoll lookup mac mailbox manual marketing mention merge metered
mime mount multipart mutation namespace negotiate nonce notfound ns offsets onboarding oidc operator
optional outbound overlay paid param params parameter parameters partition passkey password payer
pdf peer period persist placeholder placement png pointer pop prefetch preload preset pref primary
probe profiling prop provision proxy ptr purge qr quiet radio raise range reach reachable realm
receipt reconnect redeem redirects reflect refund registry relay rendering replay replica replicas
reporting reservation resend resolver restricted retention revision ring rotate rpc sampling sdk
seek selector sender sentry serialize shard shipment sidecar sitemap skeleton sku slot snippet
softlock spec spinner sql ssl sse staging stdin storefront strict stripe subscribe subdomain suspend
svg swap synchronize tagging tenant terminal threshold throttle tier tls tmp toc tracing trace
translate truncate tunnel twofactor tz unavailable unsupported upstream userinfo utility variants
verification viewport visible wasm watchlist webauthn webpack websocket ws xhr yes zip
`;

const names: ReadonlySet<string> = new Set(
  `${common} ${extra}`.split(/\s+/).filter((word) => word !== ''),
);

const extensions: ReadonlySet<string> = new Set(
  `js mjs css map json xml html htm txt csv svg png jpg jpeg gif webp avif ico woff woff2 ttf otf eot mp4 webm mp3 ogg wav pdf zip gz wasm php asp aspx jsp cgi action do`.split(
    ' ',
  ),
);

const maxWordLength = 24;

/** Splits a name in code into its words, or returns undefined when it is not written like a name in code. */
function wordsOf(name: string): readonly string[] | undefined {
  if (name.length === 0 || name.length > 40) {
    return undefined;
  }
  const body = name.replace(/^[_$@]/, '');
  if (!/^[A-Za-z][A-Za-z_.-]*$/.test(body) && !/^[A-Za-z]$/.test(body)) {
    return undefined;
  }
  const words = body
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[ _.-]+/)
    .filter((word) => word !== '');
  return words.length > 0 && words.length <= 5 ? words : undefined;
}

/** A name that is known to be harmless: every word in it is a common word of code and addresses. */
export function isKnownName(name: string): boolean {
  const words = wordsOf(name);
  if (words === undefined) {
    return false;
  }
  if (name === name.toUpperCase() && name.length > 3) {
    return false;
  }
  return words.every((word) => names.has(word.toLowerCase()));
}

/** A part of a path: short, lowercase, without digits, and a common word. */
export function isKnownSegment(segment: string): boolean {
  if (/^v[1-9]$/.test(segment) || segment === '.well-known') {
    return true;
  }
  if (segment.length === 0 || segment.length > maxWordLength) {
    return false;
  }
  if (!/^[a-z]+([_-][a-z]+)*$/.test(segment)) {
    return false;
  }
  return segment.split(/[_-]/).every((word) => names.has(word));
}

export function isKnownExtension(extension: string): boolean {
  return extensions.has(extension);
}

/** One word of a host name, such as the www in www.example.com. */
export function isKnownHostWord(word: string): boolean {
  return hostWords.has(word);
}

const hostWords: ReadonlySet<string> = new Set(
  `www api cdn static assets img images media app apps m mobile mail smtp imap pop ftp  dev staging stage test beta auth login accounts account id sso admin portal docs help support status blog shop store files file download downloads upload uploads video videos stream live ws wss socket events tracking analytics metrics logs pay payments secure web gateway edge origin proxy cache s3 data db sandbox demo preview`
    .split(' ')
    .filter((word) => word !== ''),
);
