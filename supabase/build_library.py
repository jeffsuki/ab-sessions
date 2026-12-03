"""Builds supabase/seed_library.sql: an original starter library of curricula and
databank targets (generic ABA skill areas, written for Above & Beyond).

Line format:  METHOD|Title|Deskripsi untuk orang tua
METHOD: P prompting, T trial-by-trial, % percentage, F frequency (decrease),
        F+ frequency (increase), D duration (increase), D- duration (decrease),
        L latency (decrease), I partial interval (decrease), C cold probe.
        A number after ':' overrides the goal (e.g. D:300 = 300 seconds, F+:5).
Run:  python3 supabase/build_library.py
"""
import json, pathlib

LIB = {
("Manding", "#8DC63F"): """
P|Mand for preferred item in view|Meminta benda yang disukai saat benda terlihat
P|Mand for preferred item out of view|Meminta benda yang disukai walau benda tidak terlihat
P|Mand for action (open, push, help)|Meminta orang lain melakukan sesuatu, misalnya membuka atau mendorong
P|Mand for help|Meminta bantuan saat mengalami kesulitan
P|Mand for break|Meminta istirahat dengan cara yang tepat
P|Mand for more|Meminta tambah saat ingin melanjutkan kegiatan atau makanan
P|Mand to stop or all done|Menyampaikan sudah selesai atau ingin berhenti
P|Mand for attention|Memanggil atau meminta perhatian orang lain dengan tepat
P|Mand for missing item|Meminta benda yang hilang dari sebuah kegiatan, misalnya sendok saat makan
P|Mand using 2-word phrase|Meminta dengan dua kata, misalnya "mau bola"
P|Mand using full sentence|Meminta dengan kalimat lengkap, misalnya "aku mau main bola"
P|Mand with adjective|Meminta dengan menyebut sifat benda, misalnya "bola besar"
P|Mand for information: what|Bertanya "apa" untuk mendapatkan informasi
P|Mand for information: where|Bertanya "di mana" untuk mencari benda atau orang
P|Mand for information: who|Bertanya "siapa" untuk mengetahui orang
P|Mand for information: when|Bertanya "kapan" tentang suatu kegiatan
P|Mand for information: why|Bertanya "kenapa" untuk mengetahui alasan
P|Mand for information: how|Bertanya "bagaimana" cara melakukan sesuatu
P|Mand to peers|Meminta sesuatu langsung kepada teman sebaya
P|Mand for others to attend to own activity|Mengajak orang lain melihat apa yang sedang dikerjakan
F+:10|Spontaneous mands per session|Jumlah permintaan spontan tanpa dibantu dalam satu sesi
P|Mand for removal of aversive|Meminta sesuatu yang tidak disukai dijauhkan dengan cara yang tepat
P|Accepting 'no' after mand|Menerima jawaban "tidak" atau "nanti" tanpa perilaku bermasalah
P|Waiting after mand|Menunggu dengan tenang setelah meminta sesuatu
""",
("Tacting", "#1E75BC"): """
T|Tact common objects|Menyebut nama benda sehari-hari
T|Tact familiar people|Menyebut nama orang yang dikenal
T|Tact body parts|Menyebut nama bagian tubuh
T|Tact animals|Menyebut nama hewan
T|Tact food and drinks|Menyebut nama makanan dan minuman
T|Tact clothing|Menyebut nama pakaian
T|Tact vehicles|Menyebut nama kendaraan
T|Tact household items|Menyebut nama benda di rumah
T|Tact colors|Menyebut nama warna
T|Tact shapes|Menyebut nama bentuk
T|Tact ongoing actions|Menyebut kegiatan yang sedang dilakukan seseorang
T|Tact actions in pictures|Menyebut kegiatan yang terlihat pada gambar
T|Tact adjectives (big/small, hot/cold)|Menyebut sifat benda seperti besar, kecil, panas, dingin
T|Tact prepositions|Menyebut posisi benda seperti di atas, di bawah, di dalam
T|Tact pronouns|Menggunakan kata ganti seperti aku, kamu, dia dengan tepat
T|Tact item by function|Menyebut benda berdasarkan kegunaannya
T|Tact item by feature|Menyebut benda berdasarkan cirinya
T|Tact item by class|Menyebut kelompok benda, misalnya buah atau kendaraan
T|Tact parts of objects|Menyebut bagian dari benda, misalnya roda mobil
T|Tact community helpers|Menyebut profesi seperti dokter, polisi, guru
T|Tact places|Menyebut nama tempat seperti sekolah, pasar, rumah sakit
T|Tact emotions in others|Menyebut perasaan orang lain dari ekspresi wajah
T|Tact with 2-component phrase (noun + verb)|Menyebut dengan dua unsur, misalnya "kucing makan"
T|Tact with 3-component sentence|Menyebut dengan kalimat tiga unsur, misalnya "adik minum susu"
T|Tact environmental sounds|Menyebut sumber suara yang didengar
T|Tact quantities (one/many)|Menyebut jumlah satu atau banyak
T|Tact weather|Menyebut keadaan cuaca
""",
("Intraverbal", "#B83280"): """
T|Fill-in songs|Melanjutkan lirik lagu yang dikenal
T|Fill-in fun phrases|Melanjutkan ucapan yang biasa didengar, misalnya "satu, dua, ..."
T|Fill-in animal sounds|Menjawab suara hewan, misalnya "kucing bunyinya ..."
T|Fill-in functions|Melengkapi kalimat tentang kegunaan benda
T|Answer personal information: name|Menjawab pertanyaan tentang namanya sendiri
T|Answer personal information: age|Menjawab pertanyaan tentang umurnya
T|Answer personal information: family names|Menyebut nama anggota keluarga saat ditanya
T|Answer personal information: address|Menjawab pertanyaan tentang alamat rumah
T|Answer 'what' questions|Menjawab pertanyaan "apa"
T|Answer 'where' questions|Menjawab pertanyaan "di mana"
T|Answer 'who' questions|Menjawab pertanyaan "siapa"
T|Answer 'when' questions|Menjawab pertanyaan "kapan"
T|Answer 'why' questions|Menjawab pertanyaan "kenapa"
T|Answer 'how' questions|Menjawab pertanyaan "bagaimana"
T|Answer yes/no questions|Menjawab pertanyaan dengan "ya" atau "tidak" secara tepat
T|Name items in a category|Menyebut beberapa benda dalam satu kelompok
T|Name the category of items|Menyebut kelompok dari beberapa benda yang disebutkan
T|Intraverbal by feature|Menjawab pertanyaan tentang ciri benda
T|Intraverbal by function|Menjawab pertanyaan tentang kegunaan benda
T|Answer questions about a short story|Menjawab pertanyaan setelah mendengar cerita pendek
T|Describe recent events|Menceritakan kegiatan yang baru saja dilakukan
T|Describe events from yesterday|Menceritakan kegiatan kemarin
T|Tell days of the week|Menyebut nama hari secara berurutan
T|Tell months of the year|Menyebut nama bulan secara berurutan
T|Answer opposites|Menyebut lawan kata
T|Answer 'what do you do when' questions|Menjawab apa yang dilakukan pada situasi tertentu
""",
("Listener Responding", "#319795"): """
T|Respond to own name|Menoleh atau merespons saat namanya dipanggil
P|Follow 1-step instruction with context|Mengikuti perintah sederhana dalam kegiatan sehari-hari
P|Follow 1-step instruction without context|Mengikuti perintah satu langkah tanpa bantuan situasi
P|Follow 2-step instruction|Mengikuti perintah dua langkah berurutan
P|Follow 3-step instruction|Mengikuti perintah tiga langkah berurutan
T|Select common objects|Menunjuk atau mengambil benda yang disebutkan
T|Select familiar people|Menunjuk orang yang disebutkan
T|Select body parts|Menunjuk bagian tubuh yang disebutkan
T|Select animals|Menunjuk hewan yang disebutkan
T|Select colors|Menunjuk warna yang disebutkan
T|Select shapes|Menunjuk bentuk yang disebutkan
T|Select actions in pictures|Menunjuk gambar kegiatan yang disebutkan
T|Select by adjective|Menunjuk benda berdasarkan sifat yang disebutkan
T|Select by preposition|Meletakkan atau menunjuk benda sesuai posisi yang disebutkan
T|Select from array of 6|Memilih benda yang tepat dari enam pilihan
T|Select from array of 10 or more|Memilih benda yang tepat dari sepuluh pilihan atau lebih
T|Select 2 items in sequence|Mengambil dua benda yang disebutkan secara berurutan
T|Follow instruction to give item to person|Memberikan benda kepada orang yang disebutkan
T|Follow instruction involving location|Mengikuti perintah yang menyebut tempat, misalnya "taruh di meja"
T|Respond to 'stop'|Berhenti saat diminta berhenti
T|Respond to 'come here'|Datang saat dipanggil
T|Respond to 'wait'|Menunggu saat diminta menunggu
T|Follow group instructions|Mengikuti perintah yang diberikan kepada kelompok
T|Select by negation ('not the...')|Memilih benda yang bukan disebutkan
""",
("Receptive by Feature, Function, Class", "#2B6CB0"): """
T|Select item by function|Menunjuk benda berdasarkan kegunaannya
T|Select item by feature|Menunjuk benda berdasarkan cirinya
T|Select item by class|Menunjuk benda berdasarkan kelompoknya
T|Select item by 2 features|Menunjuk benda berdasarkan dua ciri sekaligus
T|Select item by function from array of 8|Memilih benda sesuai kegunaan dari delapan pilihan
T|Select item given a sound it makes|Menunjuk benda berdasarkan bunyinya
T|Select item that goes with another|Menunjuk benda yang berpasangan, misalnya sepatu dengan kaus kaki
T|Select item that does not belong|Menunjuk benda yang tidak termasuk kelompoknya
T|Select item by where it is found|Menunjuk benda berdasarkan tempat biasanya ditemukan
T|Select item by who uses it|Menunjuk benda berdasarkan siapa yang memakainya
T|Select item by what it is made of|Menunjuk benda berdasarkan bahan pembuatnya
T|Select multiple items in a class|Menunjuk beberapa benda dari satu kelompok
""",
("Echoic", "#DD6B20"): """
T|Echo single vowel sounds|Menirukan bunyi vokal
T|Echo single consonant sounds|Menirukan bunyi konsonan
T|Echo consonant-vowel syllables|Menirukan suku kata sederhana
T|Echo reduplicated syllables|Menirukan suku kata berulang, misalnya "mama"
T|Echo 1-syllable words|Menirukan kata satu suku kata
T|Echo 2-syllable words|Menirukan kata dua suku kata
T|Echo 3-syllable words|Menirukan kata tiga suku kata
T|Echo 2-word phrases|Menirukan gabungan dua kata
T|Echo 3-word phrases|Menirukan gabungan tiga kata
T|Echo short sentences|Menirukan kalimat pendek
T|Echo with correct volume|Menirukan dengan suara keras atau pelan sesuai contoh
T|Echo with correct intonation|Menirukan dengan nada bicara sesuai contoh
T|Echo number sequences|Menirukan deretan angka
""",
("Imitation", "#D69E2E"): """
T|Imitate actions with objects|Menirukan gerakan menggunakan benda
T|Imitate gross motor actions|Menirukan gerakan tubuh besar
T|Imitate fine motor actions|Menirukan gerakan jari dan tangan
T|Imitate oral motor movements|Menirukan gerakan mulut
T|Imitate facial expressions|Menirukan ekspresi wajah
T|Imitate 2-step action sequence|Menirukan dua gerakan berurutan
T|Imitate 3-step action sequence|Menirukan tiga gerakan berurutan
T|Imitate actions from video|Menirukan gerakan dari video
T|Imitate peers|Menirukan gerakan teman sebaya
T|Imitate block designs|Menirukan susunan balok
T|Imitate drawing strokes|Menirukan goresan garis
T|Imitate actions in songs|Menirukan gerakan dalam lagu
T|Imitate speed of action|Menirukan gerakan cepat atau lambat sesuai contoh
T|Delayed imitation|Menirukan gerakan setelah jeda waktu
""",
("Visual Perceptual & Matching", "#3182CE"): """
T|Match identical objects|Mencocokkan benda yang sama persis
T|Match identical pictures|Mencocokkan gambar yang sama persis
T|Match object to picture|Mencocokkan benda dengan gambarnya
T|Match non-identical objects|Mencocokkan benda yang sejenis tetapi tidak sama persis
T|Match colors|Mencocokkan warna
T|Match shapes|Mencocokkan bentuk
T|Sort by color|Mengelompokkan benda berdasarkan warna
T|Sort by shape|Mengelompokkan benda berdasarkan bentuk
T|Sort by size|Mengelompokkan benda berdasarkan ukuran
T|Sort by category|Mengelompokkan benda berdasarkan jenisnya
T|Complete inset puzzle|Menyelesaikan puzzle tempel
T|Complete interlocking puzzle|Menyelesaikan puzzle sambung
T|Copy block design from model|Menyusun balok sesuai contoh
T|Continue a pattern (AB)|Melanjutkan pola dua unsur
T|Continue a pattern (ABC)|Melanjutkan pola tiga unsur
T|Sequence by size|Mengurutkan benda dari kecil ke besar
T|Sequence picture story|Mengurutkan gambar cerita
T|Match associated items|Mencocokkan benda yang berhubungan
T|Find hidden picture|Menemukan gambar tersembunyi dalam gambar besar
""",
("Play Skills", "#F7941D"): """
D:300|Independent play with toys|Bermain sendiri dengan mainan selama waktu tertentu
P|Functional play with toys|Memainkan mainan sesuai fungsinya
P|Cause-and-effect toy play|Memainkan mainan sebab-akibat
P|Construction play|Bermain menyusun atau membangun
P|Pretend play with self|Bermain pura-pura pada diri sendiri, misalnya pura-pura minum
P|Pretend play with doll or figure|Bermain pura-pura dengan boneka
P|Pretend play sequence of 3 actions|Bermain pura-pura dengan tiga langkah berurutan
P|Role play (doctor, shop, cooking)|Bermain peran seperti dokter atau masak-masakan
P|Parallel play near peers|Bermain di dekat teman dengan mainan serupa
P|Cooperative play with peer|Bermain bersama teman dengan tujuan yang sama
P|Turn-taking in a game|Bergiliran dalam permainan
P|Play simple board game|Memainkan permainan papan sederhana
P|Play ball games with a partner|Bermain bola bersama orang lain
P|Follow rules of a game|Mengikuti aturan permainan
P|Win and lose appropriately|Menerima menang dan kalah dengan tenang
P|Share toys with peer|Berbagi mainan dengan teman
P|Initiate play with peer|Mengajak teman bermain
P|Play outdoor playground equipment|Bermain dengan peralatan taman bermain
P|Try a new toy or activity|Mau mencoba mainan atau kegiatan baru
""",
("Social Skills", "#805AD5"): """
P|Respond to greetings|Membalas sapaan
P|Initiate greetings|Menyapa lebih dulu
P|Say goodbye|Mengucapkan sampai jumpa
P|Eye contact when addressed|Melihat lawan bicara saat diajak bicara
P|Say please and thank you|Mengucapkan tolong dan terima kasih
P|Say sorry|Meminta maaf pada situasi yang tepat
P|Share when asked|Berbagi saat diminta
P|Offer item to others|Menawarkan sesuatu kepada orang lain
P|Wait for turn|Menunggu giliran
P|Join an ongoing activity|Bergabung dalam kegiatan yang sedang berlangsung
P|Respond to peer's initiation|Merespons ajakan teman
P|Give a compliment|Memberi pujian kepada orang lain
P|Accept a compliment|Menerima pujian dengan tepat
P|Ask a peer for help|Meminta bantuan kepada teman
P|Offer help to others|Menawarkan bantuan kepada orang lain
P|Respect personal space|Menjaga jarak yang nyaman dengan orang lain
P|Use appropriate voice volume|Menggunakan suara dengan keras-pelan yang sesuai
P|Follow peer's lead in play|Mengikuti ide teman saat bermain
P|Negotiate or compromise with peer|Mencari jalan tengah saat berbeda keinginan dengan teman
P|Introduce self|Memperkenalkan diri
F+:5|Social initiations per session|Jumlah ajakan sosial yang dimulai sendiri dalam satu sesi
""",
("Joint Attention", "#00A3C4"): """
T|Follow a point|Melihat ke arah yang ditunjuk orang lain
T|Follow eye gaze|Melihat ke arah pandangan orang lain
P|Point to request|Menunjuk untuk meminta
P|Point to show|Menunjuk untuk memperlihatkan sesuatu
P|Show object to adult|Memperlihatkan benda kepada orang dewasa
P|Give object to share interest|Memberikan benda untuk berbagi rasa senang
P|Alternate gaze between object and person|Melihat bergantian antara benda dan orang
P|Respond to 'look'|Melihat saat diminta melihat
P|Comment on an object or event|Berkomentar tentang benda atau kejadian
F+:5|Spontaneous joint attention bids|Jumlah ajakan berbagi perhatian yang muncul sendiri
""",
("Emotions", "#D53F8C"): """
T|Identify emotions in pictures|Menunjuk gambar perasaan yang disebutkan
T|Label emotions in pictures|Menyebut perasaan pada gambar
T|Label own emotions|Menyebut perasaannya sendiri
T|Identify cause of an emotion|Menyebut penyebab suatu perasaan
T|Match emotion to situation|Mencocokkan perasaan dengan situasi
T|Label emotions from tone of voice|Mengenali perasaan dari nada suara
P|Express emotions with words|Menyampaikan perasaan dengan kata-kata
T|Predict how others feel|Memperkirakan perasaan orang lain pada suatu situasi
P|Show empathy to others|Menunjukkan kepedulian saat orang lain sedih atau sakit
T|Identify intensity of emotion|Membedakan perasaan sedikit dan sangat
T|Understand others can think differently|Memahami orang lain bisa punya pikiran berbeda
T|Identify what others can see|Memahami apa yang bisa dan tidak bisa dilihat orang lain
T|False-belief task|Memahami orang lain bisa punya anggapan yang keliru
""",
("Coping & Self-Regulation", "#2C7A7B"): """
P|Request a break when upset|Meminta istirahat saat mulai kesal
P|Use a calming strategy|Menggunakan cara menenangkan diri yang sudah diajarkan
P|Take deep breaths when prompted|Menarik napas dalam saat diingatkan
D:180|Wait for a preferred item|Menunggu benda yang disukai selama waktu tertentu
P|Accept 'no'|Menerima jawaban "tidak" dengan tenang
P|Accept changes in routine|Menerima perubahan jadwal atau kebiasaan
P|Transition from preferred to non-preferred activity|Berpindah dari kegiatan yang disukai ke yang kurang disukai
P|Tolerate losing a game|Menerima kekalahan dalam permainan
P|Tolerate correction|Menerima saat diperbaiki atau dikoreksi
P|Tolerate non-preferred sounds|Menerima suara yang kurang disukai
P|Tolerate being told to wait|Menerima saat diminta menunggu
P|Ask for help instead of giving up|Meminta bantuan saat kesulitan, bukan menyerah
P|Identify own level of arousal|Mengenali apakah dirinya tenang, gelisah, atau sangat kesal
P|Give up a preferred item when asked|Menyerahkan benda yang disukai saat diminta
""",
("Attending & Learning Readiness", "#4A5568"): """
D:300|Sit at table|Duduk di kursi selama kegiatan
D:120|Sit in a group|Duduk bersama kelompok
T|Hands ready|Menyiapkan tangan sebelum kegiatan dimulai
T|Look at materials|Melihat bahan belajar yang ditunjukkan
T|Scan an array before responding|Melihat semua pilihan sebelum menjawab
D:300|Work independently on a task|Mengerjakan tugas sendiri selama waktu tertentu
P|Complete a task before requesting reinforcer|Menyelesaikan tugas sebelum meminta hadiah
P|Follow a visual schedule|Mengikuti jadwal bergambar
P|Follow a token board|Bekerja menggunakan papan token
L:5|Respond promptly to instruction|Merespons perintah dengan cepat
P|Stay with the group during transitions|Tetap bersama kelompok saat berpindah kegiatan
P|Put materials away when finished|Merapikan bahan setelah selesai
P|Attend to a speaker in a group|Memperhatikan orang yang berbicara di depan kelompok
""",
("Conversation Skills", "#6B46C1"): """
P|Answer a social question|Menjawab pertanyaan sosial sederhana
P|Ask a reciprocal question|Bertanya balik kepada lawan bicara
P|Make an on-topic comment|Memberi komentar yang sesuai topik
P|Maintain a topic for 3 exchanges|Mempertahankan topik selama tiga kali bergantian bicara
P|Change topic appropriately|Mengganti topik dengan cara yang tepat
P|Start a conversation|Memulai percakapan
P|End a conversation|Mengakhiri percakapan dengan sopan
P|Take turns talking|Bergantian berbicara tanpa memotong
P|Ask for clarification|Bertanya saat tidak mengerti
P|Repair when not understood|Mengulang atau memperjelas saat lawan bicara tidak mengerti
P|Talk about others' interests|Membicarakan hal yang disukai orang lain
P|Tell a short personal story|Menceritakan pengalaman pribadi secara singkat
P|Use conversational fillers and acknowledgements|Memberi tanggapan singkat saat mendengarkan, misalnya "oh ya"
""",
("Pre-Academic: Reading", "#C05621"): """
T|Match letters|Mencocokkan huruf yang sama
T|Select uppercase letters|Menunjuk huruf besar yang disebutkan
T|Select lowercase letters|Menunjuk huruf kecil yang disebutkan
T|Label uppercase letters|Menyebut nama huruf besar
T|Label lowercase letters|Menyebut nama huruf kecil
T|Letter sounds|Menyebut bunyi huruf
T|Read syllables|Membaca suku kata
T|Read 2-syllable words|Membaca kata dua suku kata
T|Read own name|Membaca namanya sendiri
T|Match word to picture|Mencocokkan kata dengan gambar
T|Read simple sentences|Membaca kalimat sederhana
T|Answer questions about a read sentence|Menjawab pertanyaan tentang kalimat yang dibaca
T|Identify first sound of a word|Menyebut bunyi awal sebuah kata
T|Recognize common signs and labels|Mengenali tulisan umum seperti keluar, masuk, toilet
""",
("Pre-Academic: Math", "#2F855A"): """
T|Rote count 1-10|Berhitung 1 sampai 10
T|Rote count 1-20|Berhitung 1 sampai 20
T|Count objects 1-5|Menghitung benda sampai 5
T|Count objects 1-10|Menghitung benda sampai 10
T|Give a specified number of items|Memberikan benda sejumlah yang diminta
T|Select numerals 1-10|Menunjuk angka yang disebutkan
T|Label numerals 1-10|Menyebut nama angka 1 sampai 10
T|Label numerals 11-20|Menyebut nama angka 11 sampai 20
T|Match numeral to quantity|Mencocokkan angka dengan jumlah benda
T|Identify more and less|Menunjuk mana yang lebih banyak dan lebih sedikit
T|Sequence numerals 1-10|Mengurutkan angka 1 sampai 10
T|Simple addition with objects|Menjumlah menggunakan benda
T|Simple subtraction with objects|Mengurang menggunakan benda
T|Identify coins and notes|Mengenali uang logam dan uang kertas
T|Tell time to the hour|Membaca jam tepat
T|Identify first, next, last|Menunjuk urutan pertama, berikutnya, dan terakhir
""",
("Writing & Fine Motor", "#B7791F"): """
P|Tripod pencil grasp|Memegang pensil dengan tiga jari
T|Trace straight lines|Menebalkan garis lurus
T|Trace curved lines|Menebalkan garis lengkung
T|Copy basic shapes|Menyalin bentuk dasar
T|Trace letters|Menebalkan huruf
T|Copy letters|Menyalin huruf
T|Write own name|Menulis namanya sendiri
T|Copy numerals 1-10|Menyalin angka 1 sampai 10
T|Color within lines|Mewarnai di dalam garis
P|Snip with scissors|Menggunting potongan pendek
P|Cut along a straight line|Menggunting mengikuti garis lurus
P|Cut out simple shapes|Menggunting bentuk sederhana
P|String beads|Meronce manik-manik
P|Use glue appropriately|Menggunakan lem dengan tepat
P|Open and close containers|Membuka dan menutup wadah
P|Build a tower of 10 blocks|Menyusun menara dari sepuluh balok
P|Pincer grasp for small objects|Menjumput benda kecil dengan ibu jari dan telunjuk
""",
("Gross Motor", "#276749"): """
P|Jump with two feet|Melompat dengan dua kaki
P|Stand on one foot for 5 seconds|Berdiri satu kaki selama lima detik
P|Hop on one foot|Melompat dengan satu kaki
P|Walk on a line or balance beam|Berjalan di atas garis atau papan titian
P|Catch a ball with two hands|Menangkap bola dengan dua tangan
P|Throw a ball overhand|Melempar bola dari atas
P|Kick a rolling ball|Menendang bola yang bergulir
P|Walk up and down stairs alternating feet|Naik turun tangga dengan kaki bergantian
P|Pedal a tricycle|Mengayuh sepeda roda tiga
P|Gallop and skip|Berlari kuda dan melompat-lompat
P|Complete an obstacle course|Menyelesaikan lintasan rintangan
P|Imitate animal walks|Menirukan cara berjalan hewan
""",
("Self-Help: Dressing", "#975A16"): """
P|Take off shoes|Melepas sepatu
P|Put on shoes|Memakai sepatu
P|Take off socks|Melepas kaus kaki
P|Put on socks|Memakai kaus kaki
P|Take off pants|Melepas celana
P|Put on pants|Memakai celana
P|Take off shirt|Melepas baju
P|Put on shirt|Memakai baju
P|Unbutton|Membuka kancing
P|Button|Memasang kancing
P|Zip and unzip|Membuka dan menutup resleting
P|Fasten velcro or buckle|Memasang perekat atau gesper
P|Identify front and back of clothing|Membedakan bagian depan dan belakang pakaian
P|Put dirty clothes in hamper|Menaruh pakaian kotor di keranjang
P|Choose clothes for the weather|Memilih pakaian sesuai cuaca
""",
("Self-Help: Toileting", "#9C4221"): """
P|Sit on toilet when prompted|Duduk di toilet saat diminta
D:120|Remain seated on toilet|Tetap duduk di toilet selama waktu tertentu
P|Urinate in toilet|Buang air kecil di toilet
P|Bowel movement in toilet|Buang air besar di toilet
P|Request to use the toilet|Meminta ke toilet saat perlu
P|Pull pants down and up|Menurunkan dan menaikkan celana
P|Wipe after toileting|Membersihkan diri setelah buang air
P|Flush toilet|Menyiram toilet
P|Wash hands after toileting|Mencuci tangan setelah dari toilet
F|Toileting accidents|Jumlah kejadian mengompol atau buang air di celana
P|Use toilet in community settings|Menggunakan toilet di tempat umum
""",
("Self-Help: Eating", "#C53030"): """
P|Eat with a spoon|Makan dengan sendok
P|Eat with a fork|Makan dengan garpu
P|Drink from an open cup|Minum dari gelas terbuka
P|Drink from a straw|Minum dengan sedotan
D:600|Remain seated during meals|Tetap duduk selama makan
P|Try a new food|Mau mencoba makanan baru
P|Chew with mouth closed|Mengunyah dengan mulut tertutup
P|Use a napkin|Menggunakan tisu atau serbet
P|Open food packaging|Membuka kemasan makanan
P|Pour a drink|Menuang minuman
P|Clear own plate after eating|Membereskan piring setelah makan
P|Take appropriate bite size|Mengambil suapan dengan ukuran yang pas
F+:3|Bites of non-preferred food accepted|Jumlah suapan makanan kurang disukai yang diterima
""",
("Hygiene & Grooming", "#0987A0"): """
P|Wash hands|Mencuci tangan
P|Dry hands|Mengeringkan tangan
P|Wash face|Mencuci muka
P|Brush teeth|Menggosok gigi
P|Tolerate tooth brushing|Menerima saat giginya digosok
P|Comb or brush hair|Menyisir rambut
P|Tolerate haircut|Menerima saat rambutnya dipotong
P|Tolerate nail trimming|Menerima saat kukunya dipotong
P|Blow nose|Membuang ingus
P|Cover mouth when coughing or sneezing|Menutup mulut saat batuk atau bersin
P|Bathe with assistance|Mandi dengan bantuan
P|Bathe independently|Mandi sendiri
P|Wear a mask when required|Memakai masker saat diperlukan
""",
("Classroom Routines & Group Skills", "#553C9A"): """
P|Line up|Berbaris
P|Walk in line|Berjalan dalam barisan
P|Raise hand to speak|Mengangkat tangan sebelum berbicara
P|Hang up bag and put away belongings|Menggantung tas dan menyimpan barang
D:300|Participate in circle time|Mengikuti kegiatan lingkaran
P|Respond in unison with the group|Menjawab bersama-sama dengan kelompok
P|Transition between activities|Berpindah antar kegiatan dengan tertib
P|Get materials needed for a task|Mengambil alat yang diperlukan untuk tugas
P|Follow classroom rules|Mengikuti aturan kelas
P|Ask teacher for help|Meminta bantuan kepada guru
P|Work alongside peers at a table|Bekerja di meja bersama teman
P|Clean up after an activity|Merapikan setelah kegiatan
P|Pack bag at the end of the day|Membereskan tas saat pulang
P|Take turns answering in a group|Bergiliran menjawab dalam kelompok
""",
("Safety & Community", "#C53030"): """
T|Stop at the curb|Berhenti di tepi jalan
P|Hold hands in the community|Bergandengan saat di tempat umum
P|Walk beside an adult without holding hands|Berjalan di samping orang dewasa tanpa dipegang
T|Respond to 'stop' when moving|Berhenti saat diminta ketika sedang berjalan atau berlari
T|Identify dangerous objects|Mengenali benda berbahaya
T|State what to do when lost|Menyebut apa yang dilakukan saat tersesat
T|State parent's phone number|Menyebut nomor telepon orang tua
T|Identify safe and unsafe strangers|Membedakan orang yang aman dan tidak aman didekati
P|Wear a seatbelt|Memakai sabuk pengaman
P|Stay with the group in public|Tetap bersama rombongan di tempat umum
P|Wait in a queue|Mengantre
P|Order at a counter|Memesan di kasir atau konter
P|Pay for an item|Membayar barang
T|Identify body parts that are private|Mengenali bagian tubuh yang bersifat pribadi
P|Say 'no' to unsafe touch|Menolak sentuhan yang tidak aman
F|Elopement in community|Jumlah kejadian lari menjauh di tempat umum
""",
("Executive Function", "#4C51BF"): """
P|Follow a first-then board|Mengikuti papan "pertama lalu kemudian"
P|Plan the steps of a simple task|Menyebut langkah sebelum mengerjakan tugas sederhana
P|Start a task without prompting|Mulai mengerjakan tugas tanpa diingatkan
P|Finish a task before starting another|Menyelesaikan satu tugas sebelum pindah ke tugas lain
P|Check own work|Memeriksa hasil kerjanya sendiri
P|Use a checklist|Menggunakan daftar periksa
P|Organize own materials|Menata barang miliknya
T|Remember and carry out a delayed instruction|Mengingat dan menjalankan perintah setelah jeda
P|Shift to a new rule in a game|Menyesuaikan diri saat aturan permainan berubah
P|Solve a simple everyday problem|Menyelesaikan masalah sederhana sehari-hari
P|Estimate and manage time with a timer|Mengatur waktu menggunakan timer
""",
("Behavior Reduction", "#E53E3E"): """
F|Tantrum|Jumlah kejadian tantrum
D-:60|Tantrum duration|Lama tantrum dalam satu sesi
F|Aggression toward others|Jumlah kejadian memukul, menendang, atau menggigit orang lain
F|Self-injurious behavior|Jumlah kejadian menyakiti diri sendiri
F|Property destruction|Jumlah kejadian merusak atau melempar barang
F|Elopement|Jumlah kejadian lari menjauh dari area kegiatan
F|Non-compliance|Jumlah perintah yang tidak diikuti
I|Motor stereotypy|Seberapa sering gerakan berulang muncul selama sesi
I|Vocal stereotypy|Seberapa sering suara berulang muncul selama sesi
F|Screaming or yelling|Jumlah kejadian berteriak
F|Throwing objects|Jumlah kejadian melempar benda
F|Mouthing non-food items|Jumlah kejadian memasukkan benda bukan makanan ke mulut
F|Spitting|Jumlah kejadian meludah
F|Grabbing items from others|Jumlah kejadian merebut barang orang lain
I|Off-task behavior|Seberapa sering anak tidak mengerjakan tugas selama sesi
F|Dropping to the floor|Jumlah kejadian menjatuhkan diri ke lantai
F|Crying without clear cause|Jumlah kejadian menangis tanpa sebab yang jelas
L:10|Latency to comply with instruction|Waktu yang dibutuhkan sampai mulai mengikuti perintah
F|Inappropriate language|Jumlah kejadian berkata tidak pantas
I|Out-of-seat behavior|Seberapa sering anak meninggalkan tempat duduk selama sesi
""",
}

PROMPTS = [("FP", "Full Physical", "#E53E3E", "prompt"), ("PP", "Partial Physical", "#F7941D", "prompt"), ("M", "Model", "#D69E2E", "prompt"),
           ("G", "Gestural", "#38A169", "prompt"), ("Ve", "Verbal", "#319795", "prompt"), ("Vi", "Visual", "#3182CE", "prompt"),
           ("Ic", "Incorrect", "#A0AEC0", "incorrect"), ("Id", "Independent", "#805AD5", "independent")]
PROMPT_JSON = json.dumps([dict(code=c, name=n, color=col, kind=k) for c, n, col, k in PROMPTS])

def spec(code):
    code, _, arg = code.partition(":")
    n = int(arg) if arg else None
    if code == "P": return "prompting", {"goal_code": "Id", "min_count": n or 5}, PROMPT_JSON
    if code == "T": return "trial", {"goal_pct": 80, "min_trials": n or 10}, "[]"
    if code == "%": return "percentage", {"goal_pct": 80, "min_trials": n or 10}, "[]"
    if code == "F": return "frequency", {"direction": "decrease", "goal_count": n or 0}, "[]"
    if code == "F+": return "frequency", {"direction": "increase", "goal_count": n or 5}, "[]"
    if code == "D": return "duration", {"direction": "increase", "goal_seconds": n or 60}, "[]"
    if code == "D-": return "duration", {"direction": "decrease", "goal_seconds": n or 60}, "[]"
    if code == "L": return "latency", {"direction": "decrease", "goal_seconds": n or 5}, "[]"
    if code == "I": return "interval", {"direction": "decrease", "goal_pct": 20, "interval_count": 10, "interval_seconds": 30}, "[]"
    if code == "C": return "probe", {}, "[]"
    raise ValueError(code)

q = lambda s: "'" + s.replace("'", "''") + "'"
rows, seen = [], set()
for (cur, color), block in LIB.items():
    for line in block.strip().splitlines():
        code, title, desc = [p.strip() for p in line.split("|")]
        assert (cur, title) not in seen, (cur, title)
        seen.add((cur, title))
        method, config, prompts = spec(code)
        rows.append(f"  ({q(cur)}, {q(title)}, {q(method)}, {q(desc)}, {q(json.dumps(config))}, {q(prompts)})")

curricula = ",\n".join(f"  ({q(c)}, {q(col)})" for c, col in LIB)
sql = f"""-- Above & Beyond starter library: {len(LIB)} curricula, {len(rows)} databank targets.
-- Original content written for this app. Generated by build_library.py; safe to
-- re-run (existing curricula and targets with the same name are left alone).

insert into public.curricula (name, color) values
{curricula}
on conflict (name) do nothing;

insert into public.databank_targets (title, curriculum_id, method, simplified_description, config, prompt_codes)
select v.title, c.id, v.method, v.descr, v.config::jsonb, v.prompts::jsonb
from (values
{(","+chr(10)).join(rows)}
) as v(curriculum, title, method, descr, config, prompts)
join public.curricula c on c.name = v.curriculum
where not exists (select 1 from public.databank_targets d where d.title = v.title and d.curriculum_id = c.id);
"""
out = pathlib.Path(__file__).with_name("seed_library.sql")
out.write_text(sql)
print(len(LIB), "curricula,", len(rows), "targets ->", out, f"({len(sql)} bytes)")
