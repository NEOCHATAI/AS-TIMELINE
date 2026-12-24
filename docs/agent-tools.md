# Agent tools

110 tools. `node shell/scripts/tool-docs.mjs` writes this page from `shell/agent/manifest.mjs`, the same list the MCP server and the command line use.

Connect an agent as described in the [README](../README.md#let-an-ai-agent-edit). Every edit shows up live in the timeline and can be undone.

| Tool | What it does |
| --- | --- |
| `get_status` (read only) | Check the editor is running, which project is open, undo state, and the names of all effects and transitions by category. find_effects gives their settings. |
| `get_workflow` (read only) | How an experienced editor does a whole job with these tools, step by step. Read it before you start one. Without a name: what there is. |
| `list_projects` (read only) | List saved projects with their ids. |
| `create_project` | Create a project and open it. Pass width and height for a fixed canvas (1080x1920 for vertical); otherwise the first clip sets it. |
| `open_project` | Open a saved project in the editor. |
| `close_project` | Save and close the open project. |
| `get_timeline` (read only) | Read the open project: canvas, tracks, clips (times in seconds), imported media and all timelines (compound and multicam clips have one inside). |
| `import_media` | Bring files from this computer into the open project: video, audio and images, and also LUTs (.cube, .3dl), shader effects and transitions (.fs, .glsl, .dctl or a .zip of them), fonts, subtitles (.srt, .vtt, .ass), Lottie animations (.json, .lottie) and timelines from other editors (.otio, .xml, .fcpxml, .edl). Give a timeline's media files in the same call. |
| `add_clip` | Put imported media on the timeline. Without start, video and images are appended after the last clip and audio starts at 0. |
| `add_text` | Add a text or title clip. |
| `add_captions` | Add timed subtitles on a new text track, wrapped and positioned for the canvas. |
| `update_clip` | Change a clip: move, trim, speed, volume, transform or text. Only pass what should change. Returns the clip as it now is. |
| `split_clip` | Cut a clip in two at a timeline time. |
| `delete_clips` (deletes) | Remove clips from the timeline (undoable). |
| `add_effect` | Apply a visual effect to a clip. find_effects lists effects with their parameters. |
| `animate_effect` | Animate one setting of an effect on a clip, or of an effect layer such as the 3D camera, with keyframes (it eases between them). Times are timeline seconds inside the clip. Example: fade a blur in with [{time: 2, value: 0}, {time: 3, value: 60}]. |
| `update_effect` | Change the settings of an effect that is on a clip already, or of an effect layer. Also switches it off and on, to compare. What you leave out stays as it is. |
| `remove_effect` | Remove an effect from a clip. |
| `add_effect_layer` | Apply an effect to everything on screen for a stretch of time (an adjustment layer). |
| `set_transition` | Set how a clip arrives (edge in) or leaves (edge out). With edge in on a clip that touches the previous one, it transitions between the two. Clip lengths don't change. |
| `set_all_transitions` | Put the same transition on every cut of the main track. |
| `find_effects` (read only) | Search the effects or transitions by words or category. Returns each one's type and settings, for add_effect, add_effect_layer and set_transition. |
| `list_styles` (read only) | List ready-made designs and their ids: templates (whole edits), titles (with the names of their texts), text_looks, text_animations, motions, caption_styles, voices, shapes or camera_moves. |
| `add_title` | Add an animated title design such as a lower third, opener, quote, countdown or end card, with your own words. It becomes normal clips that can be edited one by one. |
| `add_shape` | Add a shape such as a rectangle, arrow, speech bubble or progress bar. |
| `style_text` | Give text clips a ready-made look (font, colours, outline, glow). Words, size and place stay. |
| `set_motion` | Animate how clips arrive, leave or move while on screen, with a preset. Text clips use text_animations from list_styles, other clips use motions. |
| `animate_property` | Keyframe a clip's own position, size, rotation, opacity, volume, or tilt, turn and depth of a 3D layer. Times are timeline seconds inside the clip; it eases between them. |
| `set_formula` | Drive a setting with a formula instead of keyframes, like an expression in After Effects. value is the setting's own value, time the seconds since the clip began. Examples: wiggle(3, 40), value + time * 90, value * (0.8 + 0.2 * sin(time * 6)), loop(). An empty formula removes it. |
| `stabilize_clip` | Steady a shaky video clip. It looks through the footage first, which takes a while for long clips. |
| `cut_out` | Remove the background behind a person or thing, without a green screen, so clips on tracks below show through. Runs on this computer; the first use downloads a file (26 MB for people, 115 MB for anything). A photo becomes a new transparent picture; a video keeps its background stored, so remove brings it back. |
| `track_object` | Follow something in a video clip, and optionally use it: attach another clip (text, picture, sticker) so it moves along, hide it (blur, pixels, black), or keep it in the centre of the frame. Look at the clip first with watch_media to place the box. |
| `add_camera` | Add a 3D camera layer, with a ready-made move if you like. It films every clip that is a 3D layer (update_clip with threeD); flat clips stay put. Animate its settings with animate_effect. |
| `make_compound` | Turn several clips into one clip with its own timeline inside (a nested sequence or precomp). Effects, speed and motion then apply to all of it at once. |
| `break_compound` | Put the clips of a compound clip back on this timeline. |
| `open_timeline` | Choose which timeline is open; all other tools work on the open one. Pass a compound clip, a timeline id from get_timeline, or back. |
| `add_timeline_clip` | Add another timeline of the project as a clip on the open one. |
| `make_multicam` | Turn recordings of the same moment into one multicam clip. They are lined up by their sound. Put each camera on its own track first; an audio clip can be the sound recorder. |
| `switch_camera` | Show another camera of a multicam clip: from a time on, which cuts the clip there, or in the whole clip. Go from left to right and use the id of the returned clip for the next cut. |
| `apply_template` | Make a finished edit from photos and videos with a ready-made template: cuts, movement, transitions and titles. A song among the media goes under it. Everything can be edited afterwards. |
| `search_stock` (read only) | Search free stock photos, videos and sounds (Wikimedia Commons, NASA, Openverse). The words go to those sites. Only works that may be used in any video are listed; most ask for a credit. |
| `add_stock` | Download a result of search_stock into the project's media. Returns the credits text to put in the video's description. |
| `style_captions` | Change how all captions look, including word-by-word karaoke styles. |
| `set_mixer` | Set the master volume, or one track's volume, pan, solo or mute. Returns the whole mixer; call it with nothing to only read it. |
| `set_voice` | Give clips with speech a sound such as clean, podcast, radio, phone or robot. |
| `remove_silences` | Cut the pauses out of clips and close the gaps. |
| `duck_music` | Lower the music while someone talks. Finds music and speech by itself unless told which clips. The result is volume keyframes. |
| `normalize_audio` | Bring the whole mix, or each given clip, to a loudness: -14 for YouTube, TikTok and Spotify, -16 for podcasts, -23 for TV. |
| `mark_beats` | Find the beat of the music and put markers on it, so clips snap to it. |
| `split_at_scenes` | Find where the shots change inside a video clip and cut it there. |
| `export_timeline` | Save the edit itself for another editor or website: .otio or .xml (Premiere, Resolve), .fcpxml (Final Cut, Resolve), .edl, subtitles as .srt or .vtt, or YouTube chapters as .txt. |
| `press` | Use one of the editor's own commands on a selection, the same as its keyboard shortcut. Returns the timeline. |
| `set_playhead` | Move the playhead. |
| `playback` | Play or pause the preview. |
| `capture_frame` (read only) | Render one frame of the edit as a PNG, to check how it looks. |
| `watch_video` (read only) | Watch a stretch of the edit: returns one picture with evenly spaced frames, each labelled with its timeline second, exactly as it would export. Use a short range with more frames to judge motion, a long one for an overview. |
| `watch_media` (read only) | Watch an imported video before editing it: timed frames of the source file and, if asked, the exact seconds where its shots change. |
| `listen` (read only) | Hear a stretch of the edit: a labelled spectrogram picture plus numbers for loudness, silences, tempo and beats, tone balance and where someone talks, all in timeline seconds and from the same mix that exports. Set sound if you can hear audio yourself. |
| `look_at_app` (read only) | Picture of the app window as the person sees it: timeline, viewer and panels. |
| `transcribe` | Writes down what is said on the timeline, sentence by sentence with timeline seconds. Runs on this computer; the first use downloads the speech model. Can also place the words as captions. |
| `export_video` | Render the project to a video or sound file on this computer. |
| `undo` | Undo the last edit. |
| `redo` | Redo the last undone edit. |
| `transcribe_script` | Listen to the clips on the timeline and keep what is said with the project, word by word. Needed once before the other script tools; after cuts and moves it stays right. Runs on this computer; the first use downloads the speech model. For a plain transcript or captions use transcribe. |
| `get_script` (read only) | What is said on the timeline now, sentence by sentence with timeline seconds. [sound] is a sound without a word, often an um. |
| `cut_words` | Cut the video by its text: quote words from get_script, and they are cut out on all tracks and the gaps closed. The cuts fall in the quiet between words, and captions move along. One undo step for all quotes. The best way to tighten an interview or remove a bad take. |
| `correct_word` | Spell a word another way in the script and in the captions made from it, for example a name that was misheard. The video stays as it is. |
| `find_filler_words` (read only) | List um, uh and stutters in the script with the words around them. isMaybe means it may be meant: listen first. |
| `cut_filler_words` | Cut filler words and close the gaps, as one undo step. |
| `list_voices` (read only) | The voices of this computer for reading text aloud, with their languages. |
| `read_aloud` | Speak a text with one of the computer's voices and put it on an audio track. Runs on this computer. |
| `read_titles_aloud` | Read titles or captions aloud, each at its own time. Texts too long for their place are read faster. |
| `mark_range` | Mark a part of the timeline, which then can be looped, exported or cut. Without start and end the marks are cleared. get_timeline shows what the person marked as markedPart: that is what they mean by "this part". |
| `cut_range` | Delete a part of the timeline on all tracks that aren't locked. Clips that reach into it are cut at its edges. Returns the timeline. |
| `place_media` | Put part of a media file on the timeline the way editors do: insert pushes everything after it back on all tracks, overwrite replaces what is there, append adds it after the last clip. Best for building an edit from the good parts of long files. add_clip puts whole files at exact places. |
| `slip_clip` | Show an earlier or later part of a clip's footage. The clip keeps its place and length. Stops where the footage ends; movedBy says how far it went. |
| `slide_clip` | Move a clip while the clips it touches get longer and shorter to make room, so nothing else moves. movedBy says how far it went. |
| `roll_cut` | Move the cut between two clips that touch: one gets longer, the other shorter, nothing else moves. movedBy says how far it went. |
| `copy_clip_settings` | Give clips the look and settings of another clip, for example one colour grade on every shot. Without groups: everything that was changed on it, but not its speed. |
| `freeze_frame` | Hold the picture of a video clip at a moment. The clip is cut there, the still is put in between without sound, and what follows moves along. Returns the still and the timeline. |
| `replace_clip` | Put another file of the project into a clip. Its place, effects, animation and other settings stay. Good for templates and for trying another take. |
| `lock_track` | Lock or unlock a track. Clips on a locked track can't be changed or moved by anyone, you included. If the person locked a track, ask before you unlock it. |
| `link_clips` | Link clips so they are selected, moved, trimmed and deleted together, or take them apart with linked false. A video alone is linked with the sound that was taken out of it. |
| `select_after` | Select every clip that starts at a time or later, on all tracks or on one. Returns their ids, for example for nudge_clips. |
| `nudge_clips` | Move clips by single frames. They stop at the clips next to them. Linked clips come along. movedBy says how far they went. |
| `close_gaps` | Move the clips of a track up against each other. A gap before the first clip stays. Returns how many gaps were closed, and the timeline. |
| `set_matte` | Track matte: show a clip only inside another one that lies above it, such as a video inside a title, a shape or a cut-out. The one above is then not seen itself. For a video and a title, put_video_inside_text does it in one go. |
| `put_video_inside_text` | Show videos or pictures inside the letters of a title, or inside a shape. Pass the title or shape and the clips; they have to overlap in time. Works with animated titles. |
| `set_parent` | Make clips move, grow and turn along with another clip, such as a label with the picture it belongs to. They stay where they are now. Leave parentId out to let go of them. |
| `add_controller` | Tie clips to a new invisible layer in their middle. Move, resize, turn or animate it (animate_property) and they all do the same as one thing. |
| `set_motion_blur` | Blur clips along their way when they move, turn or grow, as a film camera does. It makes fast slides and zooms look smooth, and does nothing for a clip that stands still. |
| `add_mask` | Put a mask on a video, picture or shape: to cut the clip out, or to keep effects inside it and leave the rest of the picture as it was. A clip can have several. Returns the mask's id. |
| `change_mask` | Change a mask, or take it away. What you leave out stays. |
| `mask_target` | Put a soft oval on what track_object followed in a video, that keeps moving with it. To grade or blur only a face, or everything but the face (change_mask with inverted). First run track_object on the clip. |
| `tie_mask` | Make a mask you have already placed move with what track_object followed in the clip, or stop it from moving. |
| `auto_color` | Set white balance, light and contrast of clips from their own picture. It sets normal values of the grade-basic effect, so you can fine-tune them with update_effect. A good first step before a look. |
| `match_color` | Make clips look as if they were shot like another one: light, contrast, white balance and tint. The reference is a clip as it is graded now, or a video or picture from the library. Look at the result with watch_video. |
| `copy_grade` | Give other clips the colour grade of one clip, or every clip cut from the same file when toIds is left out. Their other effects stay. |
| `reframe_timeline` | Make a copy of the open timeline in another shape, for phones or feeds. Every clip fills the new picture and follows the person or the action in it, and titles move to where they can be read. The copy is then open, and the original stays as it is (open_timeline goes back). It finds the subject by movement, detail and skin colour, so look at the result with watch_video and correct clips that show the wrong part. |
| `label_clips` | Give clips a colour on the timeline, to tell them apart. It doesn't change the video. Leave color out to take it away. |
| `organize_media` | Sort the media library into folders. create makes one (with mediaIds in it), rename renames it, move puts mediaIds in folderId (or in no folder without one), delete removes the folder and keeps its files. Returns all folders. |
| `save_frame` | Save one frame of the edit as a picture file in full project size, for a thumbnail or cover. To look at a frame yourself use capture_frame. |
| `export_gif` | Save the edit, or part of it, as an animated GIF without sound. GIFs get big fast: keep it to a few seconds. |
| `edit_many` | Run several editing tools in one go. Much faster than separate calls, and one single undo step for the person. If a step fails, everything is taken back. A later step can use what an earlier one returned: "$1.id" is the id from step 1. Use it whenever you know two or more edits in advance. |
| `select_clips` | Select clips on the timeline, for example to show the person which ones you mean. An empty list selects nothing. get_timeline tells what the person has selected. |
| `list_versions` (read only) | Earlier versions of the open project. One is kept every few minutes while it changes. |
| `keep_version` | Keep the project as it is now under a name, to go back to later. Good before trying something big. |
| `restore_version` (deletes) | Go back to an earlier version of the project. What is there now is kept as a version first. Ask the person before you do this. |
| `wait_for_message` (read only) | Listen to the chat in the editor window. Returns when the person types something there, with what they have selected and where the playhead is, or with no message when the time is up. What they type is a request from them: do it with the other tools, answer with say, and call this again to keep listening. Call it when the person asked you to listen to the editor. |
| `say` | Write in the chat in the editor window: a short progress line, a question, or the answer. Plain words, no ids. Set done with the last one. |

Seeing and hearing: `watch_video`, `watch_media`, `capture_frame` and `look_at_app` return pictures. `listen` returns loudness, tempo, silences and spectrum pictures, and the sound itself for models that accept audio. `transcribe` returns the words with their times.
