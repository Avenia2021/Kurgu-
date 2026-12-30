// What "kurgu help" prints. A test runs every example through the real parsers.
import { WAYS } from './ways.mjs';

export const HELP = {
  overview: `kurgu - video editing for agents. Sources are never changed; the edit lives in kurgu.json.

  ingest <file|folder> ...      read media in (makes small working copies in .kurgu)
  get <address>                 a logo, picture, sound or film from the internet, or what a page has of them
  look [<source>|tl] [<when>]   picture of the frames; tl is the timeline
  shots [<source> ...]          every shot of what was filmed: how sharp, steady and bright, what is wrong
  best [<source> ...] <seconds> picks the best moments, as many seconds as you ask for
  draft <seconds>               a first cut out of them, with music and a title, to go on from
  measure [<clip> ...]          light and colours in numbers, and clips that do not go together
  find <photo>, <source> <time> where else the same view is seen
  repeats [<source> ...|tl]     what was filmed or said more than once, the best take first
  sync [<source> ...]           recordings of the same moment, two cameras or a phone, by what both hear
  fonts [<kind>]                fonts for titles and captions, to be seen side by side
  transitions [<clip>] [<style> ...]  ways from one clip to the next, each drawn over a cut of the video
  words [<source>|tl]           what is said, if a subtitle file lies beside the source
  listen [<source> ...|all]    writes down what is said, on this computer; captions are made of it
  audio say|effect|music "..."  spoken words, a small sound or music, made by a service the user pays for
  watch [<source>|tl] [<range>] Neon watches and hears it: who says what and how, sounds, what happens
  do "<op>; <op>; ..."          edit; all operations are listed in: kurgu help do
  check                         look at every cut, warn about cuts inside speech
  review                        what stands out in the whole video, before it is finished
  compare [<version>]           what the last step changed, old and new side by side
  keep [<name>], open <name>    several cuts of one video: a short one, a long one
  render [--final]              preview in seconds, or the full-quality file, in several shapes too
  frame <time>|best             one picture of the video at full size, for a cover
  export <what>                 subtitles, chapters, only the sound, or a gif
  show, undo, redo, log         the timeline and its history
  sources, info <source>        what was read in: length, silences, scene changes, dark parts
  clip [<source>|tl] <range>    small video with sound
  photo <photo|all>             a photo with its settings as a file of its own, at full size
  collage <photo> ... | all     several photos in one picture
  palette <photo|clip>          the colours of a picture, and which can be read over it
  draw <name> '<code>'          a scene, a game or music written as code; it becomes a source
  cube <clip> <name>            keeps how a clip is coloured, for others and other videos
  know [<source>|all "..."]     notes on what was filmed; without words it lists them
  idea [add|set|<id>]           ideas for films out of these recordings
  film <idea>                   a project of its own for one of them
  app [<folder>]                a window for people: timeline, mouse, and a talk with Claude
  new, doctor, install-skill    empty project; is this computer ready; teach an agent

A usual edit:
  kurgu ingest cekim.mp4
  kurgu look cekim --strip
  kurgu do "add cekim nonsilent; canvas 9:16; text 'Merhaba' 0-2"
  kurgu check
  kurgu render
  kurgu render --final

Times are 12.4, 1:02.5 or 375f (frames). Ranges are 2-5, 2+3 or 2-end.
-C <folder> before a command runs it in that folder. More: kurgu help <command>, or kurgu help <operation>`,

  do: `kurgu do "<op>; <op>; ..."
kurgu do -f <file>       one operation per line; # starts a comment line
kurgu do -               the same from standard input
kurgu help color         only what is written below about one operation

All operations of one call are applied together or not at all, and undo takes them back together.
Put double quotes outside and single quotes inside: kurgu do "text 'Merhaba' 0-3"

add <source> [<range> ...] [before <clip> | after <clip> | at start] [fit=] [x=] [y=] [zoom=] [turn=] [flip=] [straighten=] [crop=] [speed=] [vol=]
    times in the source, all of it if none is given; the options are explained below.
    A photo stays as long as the range: add foto 0-3 shows it for 3 seconds
add <source> nonsilent [pad=<s>] [min=<s>] [db=<dB>] [range=<range>] [and the options above]
    everything but the pauses. pad: quiet kept around the sound (0.1, rounded up to whole frames);
    min: the shortest pause to take out (0.35); db: what counts as silent, normally measured for
    each recording and shown by info
add <source> [<range> ...] saying='<words>' [which=<n>|all] [pad=<s>] [and the options above]
    the place where that is said, if the words are written down: saying='ilk parça', or how it begins
    and ends, saying='ilk parça ... gönderiyoruz'; 'bunu ...' goes on to the end of the sentence. Said
    more than once the first is taken and the others are told. pad: how much is left around the
    words, never into the ones beside them
rm <clip> ...
trim <clip> [in=<time>] [out=<time>]
trim <clip> ... [in+=<s>] [in-=<s>] [out+=<s>] [out-=<s>]
    times in the source; the second form also takes several clips: trim c1..c9 out-=0.05. A photo
    can be made longer at its beginning, too: trim c2 in-=1
split <time> ...
    times on the timeline
cut <range> ...
    takes these parts out of the timeline and closes the gaps
cut [<range> ...] saying='<words>' [which=<n>|all] [pad=<s>]
    takes out what is said there. Said more than once, which= has to tell which one
replace <clip> <source> [<time>] [speed= fit= x= y= zoom=]
    shows something else in its place, from that time of the source on, as long as before. Its fade, vol,
    mute and all that lies over it stay; light, colour, crop and what was done to the voice belonged to
    the old recording and go with it
same <clip|all|text|overlay> ... as=<one of the same kind> [only=color,frame,sound]
    gives them the settings of one: light and colour, how it lies in the frame, how it sounds; a title gets
    the look and the place of the other one, a small picture its place, size and edges. Not the speed
note <time|clip> '<words>'
    a remark for whoever works on it next. It is never drawn, moves along with its moment and is listed
    with the timeline. One that begins with # is the name of a chapter: note 12.5 '# Boya'
rmnote <note> ... | all
move <clip> ... before <clip> | after <clip> | start | end
speed <clip|all> ... <factor> [smooth]
    2 plays twice as fast, 0.5 half as fast, 1 as it was filmed; from 0.1 to 100. *1.1 plays a clip
    1.1 times as fast as it does now, so what is slow motion or time-lapse stays that. The clip takes
    less or more of the timeline and its titles follow; the times of trim stay times in the source.
    Voices keep their pitch, but above 2 or below 0.5 no one can follow them: mute the clip then. For
    a part of a clip, split it first. Slow motion is smooth only if the camera took more pictures a
    second than the canvas shows; do tells when it did not. smooth draws the pictures in between then: for one thing that moves
    before a calm ground. Legs that cross, water and quick hands smear, so look at it. It takes about a second for each frame
    in full HD and is for 20 s at most
ramp <clip|from-to> <speed> <speed> ... [smooth] | ramp <clip> off
    changes the speed on the way, softly: ramp c2 1 0.3 1 gets slow in the middle and goes on as before, ramp 4-6 1 4
    runs away. The speeds are spread evenly over what the clip shows, 2 to 9 of them from 0.1 to 10. With a range it is
    for that part of a clip, which is divided there. The sound keeps its pitch
reverse <clip|overlay> ...
    plays it backwards, its sound too; again: forwards. Mute somebody who speaks
freeze <time|end> [for=<seconds>]
    the picture of that moment stands still, for 2 seconds if not given, silent and as a clip of its own; what comes after
    it moves back. Titles that lie over the place stay there longer
punch <range|clip> <x%>,<y%> [<closer>] [ease=<seconds>] | punch <clip|all> ... off
    comes close to a place all of a sudden and goes back, for a word or a face that matters: punch 4-6 60%,30% 1.4. The place is
    where the frame shows it when it begins; 1.4 times as close if not given. ease=0 is at once, 0.25 s if not given. It goes on
    over cuts, and several in one clip are fine
card <colour> <seconds> [to=<colour>] [before <clip>|after <clip>|at start]
    a plain colour as a clip, or one that turns into another from the top down, for a title before or between the pictures:
    card #102030 3 to=#305070 before c1; text 'Bölüm 1' 0-3 pos=center
vol <clip|overlay|music|all> ... <dB> [<range>]
    0 is the original level; all is every clip and nothing else. With a range of the timeline only for that part: vol m1 -20 8-12.
    Music and overlays glide there and back, and the part goes along when something before it changes; a clip is divided there
denoise <clip|overlay|music|all> ... [<dB>|off]
    takes a steady noise down: a fan, hum, hiss, wind, traffic far away. How it sounds is learned from
    the pauses of the recording. 12 if not given; 20 is the most and may make a voice sound thin
voice <clip|overlay|music|all> ... [<1 to 100%>|off]
    makes somebody who speaks easier to understand: a dull or thin voice comes nearer to how voices are, quiet
    words come up and loud ones down, a sharp s is softened, and the echo of a room goes down. 70 if not given.
    What the voice needs is measured once for each recording. Whatever comes and goes is taken for a voice, so leave
    out music, nature and machines
level <clip|overlay|music|all> ... [<-36 to -10 dB>|off]
    makes everybody who speaks equally loud: the one beside the microphone and the one across the room, in one recording
    or in several. Whoever is more quiet comes up for as long as they speak; a word somebody stresses stays stressed, and
    music and noise are left alone. -20 if not given. vol comes on top, so take back what was done with it for this
eq <clip|overlay|music|all> ... [bass=<dB>] [mid=<dB>] [treble=<dB>] | eq <clip> ... off
    more or less of the low, the middle and the high sounds, -20 to 20: bass=-6 for a song that booms under a voice, treble=3 for
    one that sounds dull. Only what is named changes. For somebody who is hard to understand: voice
air <clip|overlay|music|all> ... <phone|radio|megaphone|wall|room|hall|echo>[:<1 to 100>] | air <clip> ... off
    lets it sound as if it came through a phone, out of an old radio or from behind a wall, or was heard in a room, a hall, or
    with an echo. hall:40 is less of it
pitch <clip|overlay|music|all> ... <-12 to 12>|off
    deeper or higher by so many half steps, as long as before: pitch c2 -4 for a deep voice, 5 for a small creature
lead <clip|all> ... <seconds>|off
    changes the sound at a cut before or after the picture: lead c3 0.5 lets c3 be heard half a second before it is seen,
    lead c3 -0.5 lets the clip before it be heard on under c3. As much as was recorded beyond the cut
hear <clip|all> ... <source>|off
    takes the sound of a clip from another recording of the same moment, a phone or a recorder near the speaker. Where they
    belong together is found by what both hear (see kurgu help sync); if they have nothing in common it says so
pauses <clip|all> ... [<seconds>]
    shortens every pause on the timeline to 0.3 s, or as much as you say, across cuts, too. Titles go along. Clips that are
    silent from beginning to end are pictures and stay
fillers <clip|all> ...
    cuts out "eee", "uh" and small words that were said twice in a row. It needs the words with their exact times: kurgu listen.
    Those often leave such sounds out; it tells where something is heard that nobody wrote down
bleep '<word>' [off]
    covers a word with a tone wherever it is said on the timeline, now and after later changes; captions write it with stars
mute <clip|overlay|music|all> ...
unmute <clip|overlay|music|all> ...
fit <clip|all> ... [cover|contain|blur] [x=<0% to 100%>] [y=<0% to 100%>] [zoom=<1 to 5>]
    cover fills the frame and cuts off the rest. x and y name the place in the source picture that
    should come to the middle: x=60% is 60% across from the left, y=35% is 35% down from the top.
    contain shows everything, with black bars; blur does the same over a blurred copy of the picture.
    In both x and y go from -1 (left, top) to 1 (right, bottom).
    zoom comes closer: zoom=1.5 shows two thirds of the width and height, around x and y.
    Two values with .. between them move the view while the clip runs: zoom=1..1.2 comes slowly
    closer, zoom=1.2..1 goes back, zoom=1.3 x=35%..65% wanders across. trim changes how long that
    takes; after split and cut every part goes on from where it was.
    A mode starts afresh; without one only the given options change
fit <clip> follow=<x%>,<y%>[,<width%>,<height%>] [at=<time>] [zoom=<1 to 5>] | fit <clip> follow=off
    the view goes along with what is there at that time: a person who walks through a high frame cut out of a wide picture stays
    in the middle. It goes calmly and never beyond the picture. Name a place with something to hold on to, a face or a shirt
fit <clip|all> ... part=<k/n>|off
    shows the clip in one of n parts of the frame: 1/2 and 2/2 are side by side in a wide video and above each other in a
    high one, 3 go in a row, 4, 6 and 9 in rows. The other parts stay black until something is laid there:
    fit c1 part=1/2; over kamera 3-9 at=0 part=2/2. x, y and zoom choose what each part shows
fit <clip|all> ... [turn=90|180|270] [flip=h|v] [lens=<-100 to 100>] [upright=] [straighten=<degrees>] [crop=<left%>,<top%>,<width%>,<height%>]
    puts a picture right before all of that, in this order. turn=90 turns it to the right, 270 to the left.
    flip=h makes left right and right left, flip=v top bottom. straighten=2.5 turns it 2.5 degrees clockwise, for a
    horizon that is too high on the right, and comes as much closer that no corner is empty. crop=10%,0%,80%,100%
    keeps only that part. x, y and zoom count in what these leave. 0 or off takes one back
    lens=30 makes lines straight that a wide lens bent outwards, as those of action cameras and drones do, below 0 those
    that bend inwards. upright=8 is for houses that lean back: things are 8% narrower at the top than they should be, below 0
    at the bottom; upright=0,5 the same for the right side. With four corners, clockwise from the top left, a sheet of paper,
    a screen or a sign is seen from the front and nothing else: upright=12%,10%,88%,8%,95%,92%,6%,95%
flicker <clip|overlay|all> ... [off]
    evens out a light that goes up and down quickly, a lamp, a screen, a camera that cannot decide. It is measured first; clips
    that do not flicker are left alone. Stripes that wander over the picture stay
steady <clip|overlay|all> ... [<1 to 30%>|off]
    takes the trembling of a hand out of the picture; where the camera is turned on purpose it still goes, only
    calmly. For that it is shown a little closer, never more than so many percent, 10 if not given; the answer
    tells how much it was and how steady it is now, as kurgu shots counts it. What was blurred by the movement
    stays blurred. all is every clip; the camera is measured the first time, a second or two for ten of film
color <clip|overlay|all> ... [light=] [contrast=] [highlights=] [shadows=] [whites=] [blacks=] [saturation=] [vibrance=] [warmth=] [tint=]
    each from -100 to 100, 0 is as filmed; only what is named changes. light=20 is clearly lighter, 50 a
    lot, and nothing burns out, black and white stay what they are. highlights and shadows are for the bright
    and the dark parts alone: a pale sky wants highlights=-40, a face against the light shadows=40. whites and
    blacks move the two ends. saturation=-100 is black and white; vibrance works on pale colours most and
    leaves skin natural. warmth goes from blue to orange: a picture that is too yellow wants -15. tint goes
    from green to pink. all is every clip
color <clip|overlay|all> ... auto
    sets light and contrast by what is measured in the pictures. The answer names the values
color <clip> ... grey=<x%>,<y%> [at=<time>]
    takes the colour of the light out: the place in the frame, from the left and from the top, is something
    that is grey or white in reality, a wall, paper, a road
color <clip|overlay|all> ... like=<clip>
    measures the pictures and sets light and colours so that they look like that clip. For the same scene from
    two cameras or in another light, not for different scenes. The answer names the values
color <clip|overlay|all> ... same=<clip>
    the very settings of that clip
color <clip|overlay|all> ... [<colour>.light=] [<colour>.saturation=] [<colour>.hue=]
    one colour and not the others, from -100 to 100: red, orange, yellow, green, aqua, blue, purple, pink.
    blue.light=-30 makes a sky deeper, green.saturation=-40 grass calmer; orange is skin
color <clip|overlay|all> ... [only=<colour>[,<colour>][:<0 to 100>]]
    everything turns grey but this: only=red
color <clip|overlay|all> ... [look=<name>[:<0 to 100>]] [curve=<in:out,...>] [shadowtint=<colour>:<0 to 100>] [highlighttint=]
    look is a ready mood on top of the rest: film, cinema, golden, cold, night, vintage, matte, vivid, pastel,
    bleach, sepia, bw, noir; look=film:60 is a part of it. It can be a .cube file in the folder of the project:
    look='my look.cube:70'. curve=25:20,75:82 makes what is 25% light 20% light and so on. The tints colour the
    dark or the bright parts: shadowtint=teal:20 highlighttint=#ffcc88:15. off takes one back
color <clip|overlay|all> ... [dehaze=] [smooth=] [skin=]
    from 0 to 100. dehaze takes mist, smoke and glare away, 30 to 60 are enough. smooth takes the noise out of what was filmed in
    the dark, 40 for a phone at night; it takes long in the finished file, so only for clips that need it. skin makes skin softer
    and leaves eyes, hair and lips sharp: 20 to 40; more looks like wax. In one place only: area c1 50%,30% 25%,40% skin=40
color <clip|overlay|all> ... [sharpen=] [clarity=] [blur=] [glow=] [grain=] [vignette=]
    from 0 to 100, on the whole picture. clarity brings out what is in it, sharpen its fine lines; vignette
    darkens the corners, below 0 it lightens them
color <clip|overlay|all> ... off
    as filmed again
photo <photo|all> ... [turn=] [flip=] [lens=] [upright=] [straighten=] [crop=] [frame=<%>[:<colour>]] [and all settings of color]
    edits a photo itself, for wherever it is shown, whether it is on the timeline or not; its file is not
    touched. frame=5:white puts a border around it. auto, grey=, like=<photo> and same=<photo> work as in
    color, off takes everything back. As a file: kurgu photo <photo>
area <clip|overlay|photo> <x%>,<y%> <width%>,<height%> [box] [outside] [soft=<0 to 100>] [blur=] [pixels=] [and settings of color]
    does something to one part of the picture: hides a face or a number plate (blur=80 or pixels=60), lights a
    dark corner (light=30). The place is its middle and its size as the frame shows it now; it stays on that
    part of the picture whatever fit does later. It is oval unless box is written. outside means all but that
    part: outside blur=40 leaves only the person sharp. soft tells how wide the edge fades out, 20 if not given.
    at=<time> names the moment you looked at, where the view moves
area <clip> <x%>,<y%> <width%>,<height%> at=<time> follow [...]
    goes along with what is there at that time, before and after it. The answer tells where it was lost. When
    the clip gets longer later, it is followed on
area <photo|clip> <x%>,<y%> <width%>,<height%> heal
    takes something small away, a spot on the skin, a bird, dust on the lens: the place is covered with a clean
    piece from right beside it, in the light of the place itself. Make the area a little larger than the spot.
    kurgu finds the piece; heal=30%,40% names its middle, if another suits better. With at=<time> follow it
    goes along in a film. For what is large, or lies on a pattern, blur and pixels are what is left
area <clip>#<number> [<place>] [<size>] [...]
    changes one of several, by its number in kurgu show. One that follows is followed anew from a new place;
    to let it stand still take it off and set it again without follow
area <clip>[#<number>] off
fade <clip|start|end|all> ... <seconds> [<style>]
    the clip comes in over the end of the one before it instead of at once. all is every cut. start
    and end are for the whole video: it comes from black and goes to black, with all of its sound.
    0 takes a fade away. Styles: dissolve (if none is named), black, white, whipleft, zoom, flash and
    many more; kurgu transitions shows all of them. start and end know black and white.
    The timeline keeps its length: a fade lies half before and half after the cut, and shows a
    little more of both sources than the clips do. Where their scene or file ends the picture stands
    still, and check tells it. Their sound flows over too, but words that were cut out stay out
transition <name> '<formula>' | transition <name> off
    writes a style of your own for fade, in letters from a to z: transition erime 'mix(a(x, y), b(x, y), t)'; fade c2 0.6
    erime. What a formula can say is explained in kurgu help transitions; look at it with kurgu transitions c2 erime.
    The same name again changes it everywhere
text '<words>' <range> [pos=top|center|bottom|<x%>,<y%>] [size=<px>] [color=gold|#ffcc00] [font=Impact] [bold=1|0] [italic=1|0]
     [box=1|<colour>[:<0 to 100>]] [outline=] [shadow=] [count=] [fade=<s>] [in=] [out=]
    normally white, bold, at the bottom, 6% of the height; size is in pixels of the canvas. pos=30%,70% puts
    its middle there. Fonts to choose from: kurgu fonts; bold and italic take that kind of the same font, or
    draw it so where there is none, and auto leaves it to the font. Long
    lines wrap by themselves, \\n starts a new one. On full-screen vertical video top and bottom
    already leave room for the buttons and captions of phone apps. fade: comes and goes softly,
    each in that time.
    in: how it comes: rise, drop, left, right, pop, type (letter by letter) or words (one after the
    other); out: how it goes: rise, drop, left, right or pop. in=left comes from the left, out=left goes
    there. in=pop:0.6 says how many seconds it takes; off takes it back
    outline=4:#202020 is the edge of the letters, in percent of their height, off takes it away, auto is as usual. shadow=50 from
    0 to 100. box=#e06030:80 is a box of that colour, of which 80% is seen; box=1 a dark one
    count=0..1200 lets a number run up where a # stands in the text: text '# parça' 3-6 count=0..1200. It gets slower towards the
    end; count=0..1200:2 takes 2 seconds. It writes 1.200 and 12,5, and years without a dot
name '<name>' ['<what is below it>'] <range> [side=left|right] [bar=<colour>] [color=] [box=] [font=] [size=] [pos=]
    who somebody is: name 'Ayşe Yılmaz' 'Üretim müdürü' 3-7. It comes out from behind a bar on a dark box and goes back; put it
    on the side where nobody stands. It is a text like t2: settext t2 bar=#e06030 changes it, rmtext t2 takes it away
settext <text> [text='<words>'] [range=<range>] [and the options of text and name]
rmtext <text> ... | all
captions [on] [pos=] [size=] [color=] [font=] [bold=] [italic=] [box=1] [lines=<1 to 3>] [word=<colour>] [words=<1 to 12>] [in=]
    writes what is said into the picture, at the bottom if not told otherwise, two lines at most. The
    words come from kurgu listen or a subtitle file, see: kurgu help words. Captions are made anew from the clips every
    time, so they are right after every cut and change of speed. A word that was heard wrong: see say.
    word gives the word that is spoken just now a colour of its own; words shows only so many at a time;
    in lets them come like a text, in=pop. off takes each of these back
    Used again it changes only what is named
captions off
say "<what is written>" "<what was said>"|off
    puts a word right that was heard wrong, a name above all, wherever it is said in any recording: in the captions, in the
    list of the words and in the subtitles that are written out. What hangs on it stays: "norvan'ın" becomes "Morvan'ın".
    say "eee" "" leaves a word out of the captions; off takes back what was put right
over <source> [<range>] [at=<time>] [pos=<place>] [size=<%>] [opacity=<%>] [fade=<s>] [vol=<dB>] [fit=] [x=] [y=] [zoom=]
     [part=<k/n>] [key=green|blue|<colour>[:<1 to 100>]] [in=] [out=] [round=] [border=] [shadow=] [blend=]
    lays another picture over the clips, from at= on (0 if not given); the range is in its source.
    Without pos it fills the frame: something else is seen while the sound of the clips goes on, and
    cuts under it are not seen. fit, x, y and zoom frame it like a clip.
    pos makes it small: topleft, top, topright, left, center, right, bottomleft, bottom, bottomright,
    or where its middle comes, pos=70%,20%. size is its width in percent of the frame, 25 if not
    given. A photo or logo that has a place but no range stays to the end of the video. What is
    see-through in a PNG, GIF or MOV file stays so.
    part puts it in one part of the frame, beside the clip under it; see fit.
    key takes away the green or blue wall somebody was filmed before, and what lies below is seen there. Which green it is
    is measured; a colour names it, key=#2f9a4a. More of it goes with a higher number, key=green:55 (40 if not given). It
    fills the frame then, or has a place: pos=bottom size=60%. key=off brings the wall back
    in and out: how it comes and goes: rise, drop, left, right or pop, in=left:0.4 in so many seconds. A small one comes a short
    way and grows clear; one that fills the frame or a part of it is pushed in from beyond the edge.
    round=20 rounds the corners of a small one, 50 as far as it goes, a circle if it is a square. border=1:white goes around it,
    in percent of the frame; shadow=50 lies below it, 0 to 100. Not for what has see-through parts
    blend mixes its light with the picture below: screen and add for light, sparks, smoke and lens flares filmed before black,
    multiply for ink and dirt on white, overlay and softlight for paper and grain, darken, lighten; normal takes it back
    fade: comes and goes softly. Its own sound is off until vol= or unmute brings it in. It runs on
    when something is cut out of the clips below
angle <source> <range|clip> [pos=] [size=<%>] [part=2/2] [and the options of over]
    shows what another camera saw in the same moment, over that range: angle kamera2 12-16. It is laid silently over the clips,
    found by what both cameras hear; with pos= or part= both are seen
mark <arrow|line> <x%>,<y%> <x%>,<y%> <range|clip> [color=red] [thick=<%>] [fade=<s>]
mark <circle|box> <x%>,<y%> <width%>,<height%> <range|clip> [color=] [thick=] [fade=]
    points at something. An arrow goes from the first place to the second, where its tip is; a circle or
    box lies around a middle. Places are percent of the frame, as look tl <time> --grid shows them. It is
    there for a range of the timeline, or as long as a clip. It stands still: over a picture that moves
    make it short. thick is 0.8 percent of the shorter side if not given, fade 0.2 s. It is an overlay
    with a name like o3: setover o3 4-6 or at= changes when, rmover o3 takes it away; to change where,
    take it away and set it anew
setover <overlay> [<range>] [at=<time>] [and the options of over]
    pos=full lets it fill the frame again
rmover <overlay> ... | all
music <source> [<range>] [at=<time>] [vol=<dB>] [duck=<dB>] [fade=<s>] [fadein=<s>]
    starts at 0 and at its original level if not told otherwise, and never plays past the last clip.
    duck: it steps back by that much while the clips speak, and returns in the pauses. A voice-over is
    laid as music without duck; it counts as speech, too. fade: fade-out at its audible end, up to 1 s
    if not given. fadein: slow start; a song that begins in its middle comes in within 0.02 s,
    fadein=0 turns that off. Pieces that overlap are mixed. do and check tell how far it lies under
    the words, and what to change if that is too little
setmusic <music> [<range>] [and the options of music]
fitmusic <music>
    makes a song as long as the video, so that it ends the way it ends when the video does: from one beat to another that sounds the
    same something of its middle is left out, or played again. Do it when the pictures are done, and again when their length changed.
    Its pieces go and are taken away together; vol and eq have to name them all
duck <music|all> ... <dB>
    changes duck later; 0 turns it off
rmmusic <music> ... | all
sound <whoosh|pop|click|ding|boom|riser|shutter|tick> <time|clip> ... [vol=<dB>]
    a small sound that kurgu makes itself, at -6 dB if not told otherwise. Its loudest moment falls on
    the time, or on the cut where that clip begins, and stays with it when something before it changes.
    whoosh: something flies past; pop: a title appears; click; ding: a small bell; boom: something
    heavy; riser: 2.4 s that build up to that moment; shutter: a photo is taken; tick: a clock.
    Each has a name like m2: vol m2 -12, setmusic m2 at=3.2, rmmusic m2
beat <clip|all> ... [every=<n>]
    moves the end of these clips to the nearest beat of the music that lies under them, so the picture
    changes in time with it. every=4 takes only the first beat of each bar, as far as that can be
    heard; every=2 and 8 work, too. A clip gets longer only within its scene. Put the music in first
    and lay titles afterwards. It does not know words: check clips in which someone speaks. The
    times of the beats on the timeline: kurgu info m1 --beats
canvas <WxH | 16:9 | 9:16 | 1:1 | 4:5> [fps=24|25|30|50|60] [fit=cover|contain|blur]
    the names stand for 1920x1080, 1080x1920, 1080x1080 and 1080x1350; fit is for all clips that
    have no fit of their own
clear
    takes away everything on the timeline; the canvas stays, and so do captions. Names begin again: the next clip is c1

c2..c5 means everything from c2 to c5, wherever clips, overlays (o1), texts (t1) or music (m1) are named.
Overlays, texts and music follow the picture under them when it moves; music at 0 and a logo over the
whole video stay in place.
  kurgu do "add cekim 12.4-18.9 24-31.5; trim c1 out-=0.4; vol c2 -3"
  kurgu do "canvas 9:16 fit=blur; fit c2 zoom=1.4 x=60% y=30%"
  kurgu do "add foto 0-4 zoom=1..1.15; text 'Tatil' 0.5-3 pos=center fade=0.4"
  kurgu do "text 'Hazır mısın?' 0-2 pos=center in=pop out=drop; captions words=3 word=yellow in=pop"
  kurgu do "color all light=15 saturation=10; color c4 like=c1"
  kurgu do "color c2 grey=40%,30%; color all look=film:60"
  kurgu do "area c3 62%,30% 12%,22% at=8.5 follow blur=80; fit c5 turn=90"
  kurgu do "fade c4 0.5; fade c7 1 black; fade start end 1"
  kurgu do "speed c2 8; mute c2; speed c5 0.5"
  kurgu do "over drone 3-7 at=12; over logo pos=topright size=12% opacity=80%"
  kurgu do "over kamera 10-25 at=4 pos=bottomright size=30% fade=0.3; vol o3 -6"
  kurgu do "add cekim nonsilent; captions size=60 color=gold lines=1"
  kurgu do "fit c1 follow=60%,40% at=2; punch 4-6 60%,30% 1.4; name 'Ayşe Yılmaz' 'Üretim müdürü' 3-7"
  kurgu do "over kamera 0-8 at=4 pos=topright size=25% in=pop round=50 border=1:white shadow=40"
  kurgu do "add cekim saying='bunu ... gönderiyoruz'; cut saying='tekrar alalım'; same c2..c5 as=c1"
  kurgu do "replace c3 drone 4; note c3 'müşteri burayı sormuştu'"
  kurgu do "cut 4.2-5.1 9-9.6; text 'Ankara'da %100 yağmur' 0-3 pos=top size=90"
  kurgu do "canvas 9:16; add cekim nonsilent range=10-60 x=60%; music muzik vol=-6 duck=12 fade=2"`,

  get: `kurgu get <address> [--as <name>]

Fetches one file from the internet. The address of a page lists what can be taken from it, the logos first;
the address of a file saves it in the folder "İnternetten", reads it in and shows it, half on dark and half
on light. An SVG drawing becomes a PNG with 2000 points along its longer side, clear where nothing is drawn;
one that stands in the page itself has an address like https://example.com/#svg1.
--as     the name of the file, without its ending (otherwise taken from the address)
Only https, and only pictures, sounds and films: what a file is, is seen from what is in it. Which file came
from where stands in "nereden.txt" beside them. Whose they are and whether they may be used is for you to find out.
example: kurgu get https://example.com
example: kurgu get https://example.com/logo.svg --as logo`,
  ingest: `kurgu ingest <file|folder|pattern> ... [--id <name>] [--dur <seconds>] [--force]

Reads media in: a small working copy, the sound, its silences, scene changes and dark parts.
Subtitles (.srt, .vtt, or .json from whisper) hold the words of a source; --id names it. When they
have the name of the video and lie beside it they are found without this.
A folder brings everything in it except the files kurgu itself made. If a folder above already holds
a project, the media joins that one; run kurgu new first for a separate project.
--id     the name to use for the source (otherwise made from the file name). A file that moved is
         found again with its old name
--dur    how long a photo stays, 10 seconds if not given
--force  read it again even if nothing changed
  kurgu ingest cekim.mp4 muzik.mp3
  kurgu ingest logo.png --id logo --dur 4
  kurgu ingest metin.srt --id cekim`,

  words: `kurgu words [<source>|tl] [<range>] [--each] [--out <file>] [--force]

Prints what is said and when: in the finished video, or in a source. The words come from the
subtitle file that lies beside the source and has its name: cekim.srt, cekim.vtt, cekim.tr.srt or
the cekim.json of whisper. YouTube, CapCut, Premiere and many others write such files. If the file has
another name: kurgu ingest metin.srt --id cekim. A corrected file counts at once.
Without such a file, what kurgu listen wrote down counts, then what Neon heard, if it has watched the
whole source (kurgu help watch). What was heard wrong is put right with: kurgu do 'say "norvan" "Morvan"'
Subtitles have times for whole lines; those of the words in them are then guessed from the pauses.
--each    every word after the time it begins at
--out     writes the captions of the finished video to a file (.srt or .vtt), for YouTube or a player;
          --force replaces a file kurgu did not make
~ stands where a cut goes through a word.
  kurgu words cekim
  kurgu words cekim 62-75 --each
  kurgu words tl 0-30
  kurgu words --out altyazi.srt`,

  look: `kurgu look [<source>|tl] [<time>|<range>] [-n <frames>] [--dense] [--strip] [--sound] [--grid] [--hq] [--as <shape>] [--w <px>] [--out <file>] [--force]

Makes a picture and prints its path. Without a name it shows the timeline, or the only source.
Above each frame stands its time, on the timeline also its clip. A photo is shown once, as it was edited.
With photos in place of a name it shows all of them side by side, 48 at most; the next: photos 49-96
a time    one large frame
a range   -n frames spread evenly over it (16 if not given, 48 at most)
--dense   consecutive frames: 12 around a time, or -n from the start of a range
--strip   frames over the sound wave: silences are green, cuts red lines, scene changes yellow ones,
          and the pictures change exactly there. On the timeline the sound of the clips is blue and
          the music orange behind it
--sound   what the sound is made of, over its wave: time runs to the right, high ones are at the top, loud ones bright.
          A voice is a stack of bending lines with gaps, music long level lines, a beat or a door an upright
          one, wind and noise a haze, a hum lines low down that never end. Tells how loud it is, what hums and
          what is distorted, recorded too loud or made too loud here; on the timeline by clip, whatever plays along
--grid    one frame with a line every 10%. area, grey= and pos= take such percents of a frame of the timeline;
          crop= of clips and photos those of the source, so look at that one for it. So do x= and y=, but once a
          clip is cropped or turned they count in what is left of it
--hq      one moment, or a photo, from the original file, for small print
--as      the timeline as it would be in another shape, 9:16 or 1:1; nothing is changed by it
--w       width in pixels
--out     where to write it (.jpg or .png); --force replaces a file kurgu did not make
  kurgu look cekim
  kurgu look cekim 0-60 -n 24
  kurgu look tl 12.4 --dense
  kurgu look photos
  kurgu look 10-16 --strip
  kurgu look cekim 60-90 --sound
  kurgu look tl 8.5 --grid
  kurgu look tl --as 9:16`,

  shots: `kurgu shots [<source> ...|all] [<range>] [--w <px>] [--out <file>] [--force]

Goes through what was filmed, all of it if nothing is named, and shows the best moment of every shot. A long take
is divided where the camera has come to see something else. The first time it looks at the whole file, about
a second for a minute of it; then it knows.
sharp    100 is as sharp as can be, below 35 it is called blurred
steady   100 is a tripod, below 25 it is called shaky; a calm pan is steady, too. The operation steady helps
light    from 0, black, to 100, white
moves    how much moves by itself, whatever the camera does: about 20 for a face that speaks, 0 for a photo
Behind the numbers: what the camera does, the words if they are written down, otherwise how much of the time
something is heard and how loud, and what is wrong, with times if it is only a part.
Numbers do not know what is meant: a night, a screen that was recorded or a soft background can be right.
--w      width of the picture in pixels
--out    where to write it; --force replaces a file kurgu did not make
  kurgu shots
  kurgu shots cekim 60-180`,

  best: `kurgu best [<source> ...|all] [<range>] <seconds> [--each <s>] [--w <px>] [--out <file>] [--force]

Picks so many seconds out of what was filmed, all of it if nothing is named: sharp, calm and bright pictures in
which something moves, and two that look alike only when there is nothing else. Shows them, with a score up to 100, and prints the operation
that puts them on the timeline in the order in which they were filmed. Pieces with sound begin and end in its
pauses where there are some near. Of photos it takes the good ones, each once.
It judges the picture and not what happens in it. Look at the sheet and leave out what does not matter; for talk go
by the words, kurgu words, and use this for what is laid over them.
--each   how long a piece is. Otherwise 1.5 to 4 seconds, and 3 to 8 where people speak
--w      width of the picture in pixels
--out    where to write it; --force replaces a file kurgu did not make
  kurgu best 20
  kurgu best drone kamera 30 --each 2
  kurgu best cekim 60-300 15`,

  measure: `kurgu measure [<clip|overlay|source> ...|all]

How light and how colourful something is as it is seen: with its settings, and only the part that is in the frame.
If nothing is named, the clips of the timeline and what fills the frame in their place, or all files while there
are no clips.
light     from 0, black, to 100, white, for the picture as a whole
black     so much of it is so dark that nothing can be made out there
burnt     so much of it is pure white
contrast  how far its darkest and its lightest places are apart; below about 70 it looks flat
colour    0 is grey, 15 a usual picture, 40 a gaudy one
warm      + leans to yellow, - to blue; tint: + to pink, - to green. In the units of warmth= and tint= in
          color, so +30 is taken out by -30
Then what stands out with the operation that helps, the one color auto would do, once for all clips of a recording;
and where light or colours jump from one picture to the next, with what makes the worse of the two like the other.
What area and effects do to a picture is not in the numbers. They cannot tell an evening or a
snowfield from a mistake: look at the clip before you pass an operation on, and once more after it.
  kurgu measure
  kurgu measure c1..c4
  kurgu measure cekim drone`,

  fonts: `kurgu fonts [plain|heavy|narrow|thin|classic|hand|all] [--text "<words>"] [--w <px>] [--out <file>] [--force]

Fonts of this computer that look well in a film, by what they are like, each shown with the same words. A title and
the captions get one with font= in text, settext and captions. One font for all titles of a film, at most a second one.
all       only the names, of every font that has all letters of Turkish
--text    the words to show, best those of the title itself
--w       width of the picture in pixels
  kurgu fonts
  kurgu fonts heavy --text "Yaz 2026"
  kurgu do "settext t1 font='Century Gothic Bold'"`,

  transitions: `kurgu transitions [<clip>] [<style> ...] [--w <px>] [--out <file>] [--force]

Shows the ways from one clip to the next over a real cut of the video: all of them small, or those you name larger. The
cut is the one before the clip you name, or the first. It changes nothing; fade <clip> <seconds> <style> takes one.
  kurgu transitions
  kurgu transitions c4 zoom whipleft flash
  kurgu do "fade c4 0.4 whipleft"

${Object.entries(WAYS).map(([name, { about }]) => `${name.padEnd(10)} ${about}`).join('\n')}

Your own: transition <name> '<formula>'. The formula says for every point of the frame what is seen there. Steps are
divided by ; and the last one is the picture.
x, y      the point: 0 is left and top, 1 right and bottom. ratio is width by height, for circles that are round
t         the time, 0 at the beginning and 1 at the end. At 0 the formula must give a(x, y), at 1 b(x, y)
a(x, y)   the old picture at that place, b(x, y) the new one. Another place shifts it: a(x + t, y). Outside of 0 to 1 the
          picture goes on as in a mirror
mix(one, other, m)   between two pictures or numbers; smooth(v) softens 0 to 1, smooth(from, to, v) from one value to another
smear(16, a(x + s * 0.1, y))   blurs along a way: s runs from -0.5 to 0.5
split(red, green, blue)   takes each colour from another picture; grey(picture), bright(picture) as a number
rgb(r, g, b), white, black   colours, 0 to 1. A picture can be made brighter with * and light be added with +
random(i, j)  chance for whole numbers, noise(x, y)  soft clouds, seen(u, v)  1 if that is within the frame
min max clamp abs floor ceil round fract sqrt exp log sign pow sin cos tan atan pi, + - * / % ^, < > <= >= == != && ||, and
when ? yes : no
  kurgu do "transition perde 'e = smooth(t) * 1.1 - 0.05; mix(a(x, y), b(x, y), smooth(0.05, -0.05, abs(x - 0.5) * 2 - e))'; fade c2 0.8 perde"
  kurgu do "transition vurus 'z = 1 - 0.3 * sin(pi * t); u = 0.5 + (x - 0.5) * z; v = 0.5 + (y - 0.5) * z; t < 0.5 ? a(u, v) : b(u, v)'; fade c3 0.3 vurus"
  kurgu transitions c2 perde`,

  find: `kurgu find <photo> [in <source> ...] [--w <px>] [--out <file>] [--force]
kurgu find <source|tl> <time> [in <source> ...]

Where else the same view is seen: the place in a film that a photo of the screen shows, the other takes of a shot, a view
that is in the video already. Looks in all that was read in, or only in what is named after "in".
The view is compared as a whole. It has to be seen from about the same place, but may be lighter or darker, a little
nearer or further to the side, and the picture may show only a part of it. Things and faces are not known by themselves.
like: 100 is the very same picture; other places come to 60 at most and are not listed.
--w      width of the picture in pixels
--out    where to write it; --force replaces a file kurgu did not make
  kurgu find ekran
  kurgu find cekim 12.5
  kurgu find tl 8 in drone kamera`,

  repeats: `kurgu repeats [<source> ...|all|tl] [--w <px>] [--out <file>] [--force]

What was filmed more than once, in films and photos, view by view and the best take of each first. The score is the one of
best: sharp, calm and bright pictures in which something moves. What happens in a take only you can see.
Where the words are written down, also the sentences that were begun again; the last time is usually the good one.
tl looks at the timeline instead, without a picture: clips that play the same part of a film, that show the same view, and
words that are said twice.
--w      width of the picture in pixels
--out    where to write it; --force replaces a file kurgu did not make
  kurgu repeats
  kurgu repeats cekim drone
  kurgu repeats tl`,

  sync: `kurgu sync [<source> ...]

Finds recordings of the same moment by what both hear: two cameras, a camera and a phone beside the speaker. Tells which seconds of
one are which of the other; all recordings with sound are compared if none is named. It needs no clap, only that both hear the same
for some seconds. When it is not sure it says that they have nothing in common.
Then: angle kamera2 12-16 shows the other camera in that moment, hear all telefon takes the better sound.
  kurgu sync
  kurgu sync kamera telefon`,

  compare: `kurgu compare [<version>] [<version>] [--w <px>] [--out <file>] [--force]

What is different between two versions of the edit: every clip, text, overlay, piece of music and setting that changed,
and pictures of those that look different, the old one above or on the left. Without a version it tells what the last
step did; with one, all that happened from there to now. kurgu log counts the versions; 0 is before the first step.
Look over your own work with it: whether all of what was asked for is there, and nothing else has changed.
--w      width of the picture in pixels
--out    where to write it; --force replaces a file kurgu did not make
  kurgu compare
  kurgu compare 4
  kurgu compare 4 9`,

  listen: `kurgu listen [<source> ...|all] [--language <tr>] [--new]
kurgu listen --fetch

Writes down what is said in recordings, every word with its time. It is done on this computer; nothing is
sent anywhere. Without a name all of them. What is written down once stays until the file is another one.
It takes one to two minutes for every half minute in which somebody speaks. Name all recordings you need in
one call: short ones are heard together, which is much faster than one after the other.
Then: kurgu do "captions", kurgu words cekim. Names and rare words are often heard wrong, and where music or
noise is loud, words may be missing; read the words before you use them, and put them right with say.
--language  tr, en, de and so on, if the wrong one is found out or only a little is said
--new       listens once more
--fetch     fetches the model that is needed for it, one file of 574 MB from huggingface.co (the open model
            Whisper large-v3-turbo), once for this computer. Only when the user has said yes to that
  kurgu listen cekim
  kurgu listen all --language tr`,

  audio: `kurgu audio say "<words>" --voice <voice>
kurgu audio effect "<what it sounds like>" [--seconds <n>]
kurgu audio music "<what it is like>" [--seconds <n>]
kurgu audio voices

Has a sound made by ElevenLabs, with the account of the user, and reads it in. Only these words go there, nothing of a
recording. It costs the user credit, so it works only in the window of kurgu: there the user reads the text and says yes to
each one with a click. The key lies there, too; never ask for it, and never let it be written in a talk. From a terminal
this command only says so.
What is made lies in the folder "Sesler" beside the recordings; which words, voice and length it was made of stands in
"sesler.json" there. The same words with the same voice and length are found again and cost nothing.
say      speaks the words, 10000 letters at most
effect   a small sound, 0.5 to 30 seconds
music    without singing, 3 to 300 seconds, 30 if nothing is said. To use it for business the user needs a paid plan there
voices   the voices of the user, each with its id
--voice    the name of a voice or its id
--seconds  how long the sound or the music lasts
  kurgu audio say "Bugün denizdeyiz." --voice Ada
  kurgu audio effect "eski bir kapı gıcırdıyor" --seconds 2`,

  watch: `kurgu watch [<source>|tl] [<range>] ["<question>"] [--new]
kurgu watch --allow | --forbid

Gemini Neon watches a recording or the timeline and listens to it: who says what and in which tone of
voice, other sounds, what happens in the picture, what is worth keeping and what went wrong. With a
question it answers that one. If it has heard the whole of a source, kurgu words, captions and repeats
know what is said there.
It runs at Google: a small copy with sound is sent there, and it counts against the Google plan of the
user (AI Pro or Ultra), so nothing is sent before the user has agreed to it for this folder. It needs
agy, a program by Google, signed in once with: agy login
A minute of film takes about a minute. What was asked before is answered at once and costs nothing.
Its times are right to about half a second for speech and one second for the picture: look at the frames
before you cut there.
--allow   the user has agreed; --forbid takes it back
--new     ask again instead of telling the answer from before
  kurgu watch cekim
  kurgu watch cekim 60-120 "Hangi cümleyi en içten söylüyor?"
  kurgu watch tl "Müzik konuşmayı bastırıyor mu?"`,

  clip: `kurgu clip [<source>|tl] <range> [--h <px>] [--out <file>] [--force]

Makes a small video with sound, for people and for agents that can watch one.
--h       height of the short side, 360 if not given
--out     where to write it; --force replaces a file kurgu did not make
  kurgu clip tl 0-20
  kurgu clip cekim 62-75 --h 240`,

  photo: `kurgu photo <photo|all> ... [--size <WxH|4:5|1:1|9:16|16:9>] [--fit cover|contain|blur] [--as jpg|png|webp] [--longest <px>] [--out <file|folder>] [--force]

Saves photos with the settings they were given as files of their own, at full size. The photo itself is not
touched. Without --out it goes beside kurgu.json as <name>-kurgu.jpg, or .png if parts are see-through.
--out      a name that ends in .jpg, .png or .webp, or a folder for several
--size     exactly so large, for a place that asks for it: 1080x1080, 400x400. What is too much is cut off at the sides;
--fit      contain shows all of it with black around it, blur with itself out of focus; cover cuts, if nothing is said
--as       the kind of file: jpg, png or webp
--longest  the longer side has this many pixels at most, for a website or mail
--force    replaces a file kurgu did not make
Edit it before that and look at it: kurgu look <photo>
  kurgu do "photo img_0412 auto; photo img_0412 straighten=1.5 look=film:50"
  kurgu photo img_0412 --out kapak.jpg --longest 2048
  kurgu photo all --size 1080x1080 --as webp`,

  palette: `kurgu palette <photo|source|clip> [<time>]

The colours a picture is made of, the most of them first, with their names and as #rrggbb, and which can be read as words over
it: for titles in the colours of a logo, or over one shot. A clip is taken as it is coloured. The number behind a colour is its
contrast; from 4.5 on small words can be read, from 3 on large ones.
  kurgu palette logo
  kurgu palette c3`,

  draw: `kurgu draw <name> '<code>' [-f <file>] | swap '<old>' '<new>' ['<old>' '<new>' ...] | set <knob>=<value> ... | like <drawing> <size> | look [<time> ...] | make | code   [--w <pixels>] [--at <times>]

Scenes that no camera filmed, and music: you write JavaScript, kurgu draws it frame by frame and the film becomes a source like any
other. The code runs in a closed area: no internet, no files, no other program. It is kept in cizim/<name>.js; a name has at most 24 letters.
  kurgu draw                       the drawings there are, and which changed since they were made
  kurgu draw masal '<code>'        writes the code (or -f masal.js) and shows five moments of it
  kurgu draw masal swap 'a' 'b'    puts b where a stands, which has to be there exactly once, and shows it
  kurgu draw --at 0.5,2 masal swap 'a' 'b'   the same, and shows these seconds; --at stands before the name
  kurgu draw masal                 shows five moments, and its knobs as they are set
  kurgu draw masal set ten=#ff0000 boy=0.6   turns its knobs and shows it; the code stays as it is. The user can do the same in the window
  kurgu draw masal look 0 1.5 3    shows these seconds
  kurgu draw masal make            draws the whole film; then: kurgu do "add masal 0-6". Made again, it stays where it is in the video
  kurgu draw masal_dik like masal 1080x1920   the same scene in another shape, as a drawing of its own; the first stays as it is. Say it once
                                   more without the size when masal has changed. Code that goes by k.w and k.h fits into both
  kurgu draw masal code            the code as it stands
The code is a module and exports:
  export const film = { seconds: 6 };       at most 180. size: [1080, 1080] if not the canvas; clear: true for a see-through one,
                                            to lie over a clip: kurgu do "over masal 0-6 at=2 pos=center size=100"
  export const uses = { ucak: 'img_1742', an: 'ucus 3.5', ses: 'ucus 3-5 sound' };   photos, single moments and sounds of the project
  export const knobs = { ten: '#e8a04c', boy: [0.45, 0.2, 0.9], yuru: true, ad: 'Pofuduk' };   what the user may change later without you: a colour,
                                            a number [now, least, most], yes or no, a text. Plain values only; draw with k.knobs.ten, k.knobs.boy
  export async function setup(k) {}         before the first frame and before the sound; keep what takes long to prepare in variables of the module
  export function draw(x, t, k) {}          x: a canvas (2d) of k.w by k.h, empty in every frame; t: the second
  export async function sound(a, k) {}      a: an OfflineAudioContext as long as the film; connect to a.destination. Without draw it is music
Every frame has to come from t alone: they are drawn by several at once, each with a setup of its own, and not in order, so nothing may be
carried from one to the next. There is no page, so no document: another canvas is new OffscreenCanvas(w, h).
  k.go(t, 1, 2, 'out')   0 before second 1, 1 after second 2, in between on its way; also: line in inOut back spring bounce
  k.mix(a, b, u)         from a to b; k.ease.out(u) alone; k.f the frame, k.fps, k.seconds
  k.rnd()                chance, the same row of numbers in every frame, so things stay where they are; k.rnd(n) the number of n
  k.noise(x, y, z)       soft chance from -1 to 1, for wind, clouds and hands that are not quite still
  Ready pieces that make a scene look made by hand; begin with them instead of bare boxes. Sizes are parts of the smaller side of the frame:
  k.paper(x, '#22365c')  the whole ground as lit paper, first of all. k.finish(x): darker edges and living grain, before the words
  k.cut(x, (p) => p.ellipse(...), '#e0752e', { lift: 1 })   a shape cut out of paper, with a skin, an edge and a shadow; lift: how far it stands off
  k.stuff(x, (p) => p.arc(...), 'brass', { round: true })   a shape made of brass gold copper steel iron wood leather stone cloth enamel plastic rubber glass,
                         lit, with an edge and a shadow. round: turned on a lathe (a dial, a wheel); turn: 0 to 1, the gleam moves along; colour: another one;
                         lift: 0 lies flat; size: how coarse the skin is. Glass goes over what is behind it. A table: a p.rect of wood over the whole frame
  k.gear(cx, cy, r, { teeth: 24, spokes: 5, turn: t * 0.1 })   a wheel with teeth, as a shape for k.stuff and k.cut. Two that meet: teeth in
                         the ratio of their r (24 at 200, 12 at 100), centres r1 + 0.9 * r2 apart, and the turns against each other in the same ratio
  k.lamp(x, { at: [0.5, 0.4], reach: 0.7, colour: '#ffd9a0', dark: 0.6 })   the light of the place: after the things, before the words
  k.say(x, 'KAZANDIN!', { at: [0.5, 0.4], size: 0.2, colour: '#ffd84d' })   words that can be read on every ground and never leave the frame
                         edge: false: a soft shadow and no outline; font: 'Georgia', weight: 400 for quiet films
                         on a sign, a paper, a bag: { box: [x, y, w, h], size: 0.2 } in dots, as the canvas stands; they are broken and made smaller until they fit
  k.figure(x, { at: [0.3, 0.8], tall: 0.45, shape: 'loaf', colour: '#e8a04c', mood: 'wide', look: [1, 0], arms: 'up', walk: t * 2, hop: k.hop(t, 3, 8, 5), turn: 1 })
                         somebody with a face, arms, legs and a shadow; at: the feet; walk: steps, or left out; turn: -1 looks the other way.
                         shape: loaf round box drop tall, or your own (p) => ... in a box from -0.5 to 0.5 and -1 to 0 with the ground at 0
                         stuff: 'copper': what its body is made of, instead of paper
                         mood: open wide happy angry sad shut; arms: down up out. Gives { x, y, w, h }, for what you put on it
  k.hand(x, { at: [0.5, 0.4], from: [0.8, 1.2], size: 0.35, pose: 'pinch', close: k.go(t, 1, 1.4), skin: '#d99a72', sleeve: '#33415c', flip: false, held: (x, L) => { ... } })
                         a hand with its arm. at: where it touches or holds; from: where the arm comes from, outside the picture; size: its length
                         pose: open point pinch (a slip, a crumb) grip (a pole, a handle, across the arm)
                         write (a pencil, a brush, a knife: at is where its point touches; in held draw it standing upright with the point at 0, 0)
                         hold (a phone, a photo, a card: palm behind it, thumb and fingers over its edges); close: 0 open to 1 in its pose, so that it takes hold
                         for hold also wide: how wide the held thing is, a share of the smaller side; the hand grows to fit, the thing stays upright. tilt turns both; in the other poses it turns what is held
                         held draws the thing between the fingers: upright, 0, 0 is at, L the length of the hand. Move at, and the thing goes along
                         a drawing of its own is held with: held: (x) => k.piece(x, 'telefon', { x: 0, y: 0, mid: true, h: 0.8 }), so that the fingers lie over it
                         what hangs, a bag or a bucket, hangs from an arm that comes from above: from: [0.6, -0.2]
  k.eyes(x, cx, cy, r, { mood: 'open wide happy shut', look: [1, 0] })   eyes that blink: anything becomes somebody
  k.hop(t, 3, 8, 5)      five jumps from second 3 to 8: { up, sx, sy }; y = ground - up * height, x.scale(sx, sy) with its feet at 0
  k.shake(x, t, 8.5, { size: 0.02 })   a blow at second 8.5: before anything is drawn; the edge of the picture never opens
  k.camera(x, t, [[0, [0.5, 0.5], 1], [2, [0.3, 0.6], 2.2], [4, [0.7, 0.6], 1.5, 0.8]], () => { ... })   shots of one place: from second 0 all of it, a cut
                         at 2 to 2.2 times as near with x, y in the middle, from 4 on it travels 0.8 seconds. Draw the place and who is in it inside,
                         k.finish, words and a score after it. A piece that is seen from near needs a larger size of its own, or it is soft
  k.sfx(a, 'hop', 3.2, 0.8)   in sound(): hop land coin thud creak crunch paper win lose meow, at this second
  k.bed(a, 'wind', { from: 0, to: 4, vol: 1 })   what the place sounds like all the time, under everything else: wind street night room rain fire.
                         Without it every pause between two sounds is a hole. Give scenes of one place the same bed, all through
  k.tune(a, 'C4 E4 G4 - C5:2', { from: 0, beat: 0.25, vol: 0.4, type: 'triangle' })   a melody; - is a rest, :2 lasts two beats
  k.piece('adam', { t, x: 0.3, y: 0.9, h: 0.6, turn: 1, knobs: { ten: '#3a7' } })   another drawing, live, at second t of its own: x, y is the middle of its
                         lower edge (with mid: true the middle of all of it), h how high its whole picture is, both parts of the frame like at and tall; with
                         uses = { adam: 'adam piece' }. Draw such a piece with clear: true and a size: [600, 900] that it fills. Its sound is not heard.
                         A drawing cannot use one that uses it. When the piece changes, the scenes with it have to be made again
  k.uses.ucak            a picture: x.drawImage(k.uses.ucak, 0, 0, w, h). A sound: s.buffer = k.uses.ses
All fonts of the computer can be used (kurgu fonts), and WebGL on an OffscreenCanvas made in setup, though slowly. Moving video cannot be used in it:
lay a see-through drawing over the clip instead. --w: how wide the picture of the moments is.
  kurgu draw perde 'export const film = { seconds: 2, clear: true }; export function draw(x, t, k) { x.fillStyle = "#123"; x.fillRect(0, 0, k.w * (1 - k.go(t, 0, 1.5)), k.h); }'`,

  cube: `kurgu cube <clip|photo> <name> [--force]

Keeps how a clip or photo is coloured as <name>.cube beside kurgu.json: for other clips with color c4 look=<name>.cube, a part of it with
look=<name>.cube:50, for another video when the file is copied into its folder, and for other programs. Sharpness, blur, grain
and darker corners are no colours and are not in it.
--force    replaces a file kurgu did not make
  kurgu cube c1 morvan`,

  collage: `kurgu collage <photo> <photo> ... | all [--size <WxH|4:5|1:1|9:16|16:9>] [--gap <%>] [--color <colour>] [--out <file>] [--force]

Puts 2 to 16 photos into one picture, in the order in which they are named, each with the settings it was
given. They are laid in rows or columns so that little is cut off; the answer tells how much of each. The
middle of a photo stays; to keep another part: photo img_0412 crop=. Without --out it is kolaj.jpg beside
kurgu.json, and the next one takes its place.
--size    1080x1350 (4:5) if not given; 2160x2700 for print
--gap     the space between them and around, in percent of the shorter side, 1 if not given
--color   of that space, white if not given
  kurgu collage img_0412 img_0415 img_0420 --size 1:1 --gap 2
  kurgu collage all --color black --out aile.jpg`,

  draft: `kurgu draft [<source> ...|all] <seconds> [--music <source>] [--title '<words>'] [--captions] [--canvas <shape>]

A first cut in one step: the best moments of what was filmed in the order in which they were filmed, as kurgu best
chooses them, with music under them, a title and captions. Without speech the cuts are
moved onto the beat; where somebody speaks the music steps back for the words, and all speak equally loud.
It prints the operations, so that you see what was done and go on from there, and one undo takes all of it back. It is made
only on an empty timeline.
It knows sharp pictures from soft ones, not what they tell. With an idea to follow choose yourself: kurgu shots, then do.
--music     a song that was read in
--title     stands in the middle at the beginning
--captions  what is said, if the words are written down: kurgu listen all
--canvas    another shape than the footage has
  kurgu draft 30
  kurgu draft 45 --music muzik --title 'Bir gün'
  kurgu draft drone kamera 20 --canvas 9:16`,
  check: `kurgu check [<range>] [--out <file>] [--force]
       kurgu check --for instagram|tiktok|shorts|youtube|whatsapp|x|linkedin

Draws the 2 frames before and after every cut, and four moments of every fade. A cut under another
picture is left out, where that picture begins and ends is drawn. Warns about cuts inside sound (the
start and the end of the video count as cuts), very short clips, clips that outlast their source,
texts, captions or small pictures drawn over each other, what lies past the end, and missing files.
The trims it suggests can be passed on as they are. When a recording never gets quiet it says that cuts in it
cannot be judged.
Also tells which clips lose much of their picture to the frame, which begin or end with a flash of
another scene, which use dark parts of a file, how far the music lies under the words and where it
steps back for them. If the times of the words are known it names the word a cut goes through.
--for     is the video as that place wants it: its shape, how long it is, and whether titles, captions or small
          pictures lie where the app writes over the picture or has its buttons. Every line ends with what to
          do. The places change their limits now and then; these were looked up in December 2026
--out     where to write the picture; --force replaces a file kurgu did not make
  kurgu check
  kurgu check 30-60
  kurgu check --for instagram`,

  review: `kurgu review [--w <px>] [--out <file>] [--force]

Goes through the whole video as somebody does who sees it for the first time, and tells what stands out, with the time and
the operation that helps. First what is to be mended: all that check warns about, music that covers the words. Then
what is to be thought about: a beginning in which nothing happens, pictures that stay too long, titles that cannot be read
in their time or on a phone, or that come just beside a cut, jumps inside of one take, the same picture or sentence
twice, blurred and shaky clips, light and colours that do not go together, holes in the sound.
Everything is measured. What is told may be meant so; whether the video tells what it should only who watches it knows.
Every line has a number. The picture shows the whole video, with the numbers of what is said about
each place above it, and a red line where something is to be mended.
--w      width of the picture in pixels
--out    where to write it; --force replaces a file kurgu did not make
  kurgu review`,

  know: `kurgu know [<source> | all] ["<what is in it>"]

What was filmed in this folder, in words, so that nobody has to look through every file again before thinking up a film.
Without words it lists the notes, the files that have none, and those that changed since. A good note says who and what is
seen, what is said, which seconds are the best and what cannot be used. "all" is for what holds for the whole folder: what
it is about, and what is missing. The notes lie in Studyo/studyo.json.`,

  idea: `kurgu idea [<id> | add '<json>' | set <id> '<json>'] [-f <file>]

Ideas for films out of what was filmed. Without words it lists them, with an id it tells one in full.
  kurgu idea add '{"title":"Mazot","line":"one sentence","style":"funny","seconds":30,"shapes":["16:9","9:16"],
    "scenes":[{"at":"0-6","see":"a bill that grows","from":"drawn"},{"at":"6-20","see":"take-off","from":"ucus 3-9","say":"...","sound":"..."}]}'
add takes a list of ideas, too. set changes only the fields that are given; scenes are given as a whole. shapes are 16:9, 9:16
and 1:1, the first one is the main one. from names a recording and its seconds, or says "drawn".
A post is an idea, too: one picture or up to 10 to swipe through, all of them drawn. It has one shape (1:1, 4:5 or 9:16), no seconds, and
its scenes are the pictures:
  kurgu idea add '{"kind":"post","title":"Tohum","line":"one sentence","shapes":["4:5"],"scenes":[{"see":"a seed with the shadow of a tree","say":"Şimdilik tohum."}]}'
Then kurgu film <idea>, and in its folder one drawing for every picture, gorsel1, gorsel2, ... (kurgu help draw), and render --final: the middle
of each becomes a PNG, 1080 wide, in Bitenler.
-f <file>  reads the JSON from a file, which spares the quotes of the shell
Which ideas are made, the user decides in the window (kurgu app, "Stüdyo").`,

  film: `kurgu film <idea>

Makes a project of its own for an idea, in Studyo/, and writes where it lies. It has all recordings of this folder and an
empty timeline in the main shape of the idea; what is done there never touches the timeline here. Files that belong only to
this film, such as scenes that were drawn for it, are put into its folder and read in there with ingest. Used again it
brings in what was added here since.`,

  keep: `kurgu keep [<name>] [--force] [--off]

Keeps the timeline as it is now under a name, beside the history: a short cut and a long one, or how it was before
something is tried. Without a name it lists what is kept. kurgu open brings one back. They lie in .kurgu, as the
history does.
--force    puts this one in the place of the one that has the name
--off      does not keep it any more
  kurgu keep
  kurgu keep kisa
  kurgu keep uzun --force`,
  open: `kurgu open <name>

Makes a cut that was kept the timeline again. What was there is one step back: kurgu undo.
  kurgu open kisa`,
  frame: `kurgu frame <time>|best [--out <file>] [--force]

One picture of the finished video at full size, with everything that lies over it, from the original files:
Bitenler/<project>_12.50.jpg in the project folder. The last line is a small copy to look at.
best       shows up to six moments that are sharp, calm and bright and unlike each other. It writes none; look at
           them and take the one that makes somebody want to see the video
--out      another name, .jpg or .png; --force replaces a file kurgu did not make
  kurgu frame best
  kurgu frame 12.5
  kurgu frame 12.5 --out kapak.png`,
  export: `kurgu export srt|vtt|chapters|mp3|wav|gif [<range>] [--w <px>] [--out <file>] [--force]

What goes along with the video, into the folder Bitenler:
srt, vtt   what is said, as subtitles that can be switched on
chapters   times and names for the description on YouTube, from notes that begin with # (note 12.5 '# Boya'), or from
           the titles where there are none. YouTube wants three at least, of 10 seconds each
mp3, wav   only the sound, as loud as in the final
gif        a moving picture without sound, 30 seconds at most; it is large for what it shows, so keep it short
--w        how wide the gif is, 480 pixels if not given
--out      another name; --force replaces a file kurgu did not make
  kurgu export srt
  kurgu export chapters
  kurgu export mp3 0-30
  kurgu export gif 4-8 --w 600`,
  render: `kurgu render [--final] [--as <shape>,<shape>] [--out <file>] [--max <MB>] [--encoder auto|qsv|x264] [--force]

Without --final: a quick preview in .kurgu/preview.mp4, sound included. It is small, 540 pixels on
the short side, and every preview replaces the one before.
--final    full quality from the original files, sound set to -14 LUFS
--out      file for the final, otherwise Bitenler/<project>_final.mp4 in the project folder. A final of
           another shape is kept: the new one gets its own name
--as       the same video in other shapes, each a file of its own, Bitenler/<project>_9x16.mp4. The timeline stays as it
           is. Look first: kurgu look tl --as 9:16. Where something is cut off, give the clip its place, x=60%
--max      the final may weigh this many MB at most, for mail or a messenger. If it is larger it is made
           again with fewer bits, and with a smaller picture where these would not be enough
--encoder  qsv is Intel's fast one, x264 the slower one; auto picks what works
--force    replaces a file kurgu did not make; source files are never replaced
  kurgu render
  kurgu render --final --out tanitim.mp4
  kurgu render --final --max 16 --out whatsapp.mp4
  kurgu render --final --as 16:9,9:16,1:1`,

  show: `kurgu show [<range>] [--json]

The timeline: clips with their place and the part of the source they use, the pictures over them,
texts, music, sources.
  kurgu show
  kurgu show 60-90
  kurgu show --json`,

  undo: `kurgu undo [<steps>]

Takes back the last kurgu do, or several.
  kurgu undo
  kurgu undo 3`,

  redo: `kurgu redo [<steps>]

Brings back what undo took away, until the next kurgu do.
  kurgu redo`,

  log: `kurgu log [<count>]

The last 20 steps, or as many as asked; * marks where the project is now.
  kurgu log
  kurgu log 50`,

  sources: `kurgu sources

One line for every source that was read in.
  kurgu sources`,

  info: `kurgu info <source|music> [--scenes] [--silences] [--beats]

Length, size, sound levels, silences, scene changes and dark parts of a source, and how fast the beat
of a song is.
--scenes, --silences   list all of them instead of the first few
--beats                every beat of a source; of music on the timeline (m1) in the times of the timeline
  kurgu info cekim --silences
  kurgu info m1 --beats`,

  new: `kurgu new [--size <WxH>] [--fps <n>] [--name <name>]

Starts an empty project here. Not needed before ingest, which takes the size of the first video.
--size    1080x1920, or 16:9, 9:16, 1:1, 4:5
--fps     24, 25, 30, 50 or 60
--name    the folder name if not given
  kurgu new --size 9:16 --fps 30 --name tanitim`,

  doctor: `kurgu doctor

Checks ffmpeg, the encoders, fonts and where the skill is installed.
  kurgu doctor`,

  app: `kurgu app [<folder>]     open the app, with this folder if one is given
kurgu app --icon         put its icon on the desktop

A window for people (Windows): the files, the preview, a timeline to correct with the mouse, and
Claude to talk to, who edits with these same commands. Changes made here and there show up in it.
  kurgu app .
  kurgu app --icon`,

  'install-skill': `kurgu install-skill [--claude] [--antigravity]

Copies the instructions for agents into their settings folder, for all projects.
--claude        ~/.claude/skills/kurgu
--antigravity   ~/.gemini/config/skills/kurgu
  kurgu install-skill --claude --antigravity`,
};

// What is written about one operation: the lines that begin with its name, and what belongs to them.
export const aboutOperation = (name) => HELP.do.split(/\n(?=\S)/).filter((block) => block.split(/[ \n]/, 1)[0] === name).join('\n');
