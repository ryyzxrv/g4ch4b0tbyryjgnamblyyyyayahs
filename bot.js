const { Telegraf, Markup } = require('telegraf');
const sqlite3 = require('sqlite3').verbose();
const moment = require('moment');
const fs = require('fs');
const path = require('path');
const config = require('./config');

// Inisialisasi bot
const bot = new Telegraf(config.BOT_TOKEN);

// Inisialisasi database
const db = new sqlite3.Database(config.DATABASE_NAME);

// Cooldown system untuk gacha
const gachaCooldown = new Map();

// Initialize database tables
function initDatabase() {
    db.serialize(() => {
        // Users table
        db.run(`CREATE TABLE IF NOT EXISTS users (
            user_id INTEGER PRIMARY KEY,
            username TEXT,
            first_name TEXT,
            daily_limit INTEGER DEFAULT 5,
            bonus_limit INTEGER DEFAULT 0,
            total_gacha INTEGER DEFAULT 0,
            joined_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);

        // Items table
        db.run(`CREATE TABLE IF NOT EXISTS items (
            item_id INTEGER PRIMARY KEY AUTOINCREMENT,
            item_name TEXT UNIQUE,
            rarity TEXT,
            file_id TEXT,
            file_type TEXT
        )`);

        // History table
        db.run(`CREATE TABLE IF NOT EXISTS gacha_history (
            history_id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            item_name TEXT,
            rarity TEXT,
            file_id TEXT,
            file_type TEXT,
            obtained_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users (user_id)
        )`);

        // Redeem codes table
        db.run(`CREATE TABLE IF NOT EXISTS redeem_codes (
            code TEXT PRIMARY KEY,
            limit_bonus INTEGER DEFAULT 1,
            used_by INTEGER DEFAULT NULL,
            used_at DATETIME DEFAULT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (used_by) REFERENCES users (user_id)
        )`);

        // Groups table
        db.run(`CREATE TABLE IF NOT EXISTS groups (
            group_id INTEGER PRIMARY KEY,
            group_name TEXT,
            added_by INTEGER,
            added_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (added_by) REFERENCES users (user_id)
        )`);

        // Broadcast history table
        db.run(`CREATE TABLE IF NOT EXISTS broadcast_history (
            broadcast_id INTEGER PRIMARY KEY AUTOINCREMENT,
            message_text TEXT,
            total_users INTEGER,
            success_count INTEGER,
            failed_count INTEGER,
            sent_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);

        // Owners table
        db.run(`CREATE TABLE IF NOT EXISTS bot_owners (
            owner_id INTEGER PRIMARY KEY,
            username TEXT,
            first_name TEXT,
            added_by INTEGER,
            added_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (added_by) REFERENCES users (user_id)
        )`);

        // Script files table
        db.run(`CREATE TABLE IF NOT EXISTS script_files (
            file_id INTEGER PRIMARY KEY AUTOINCREMENT,
            file_name TEXT,
            file_type TEXT,
            telegram_file_id TEXT,
            file_size INTEGER,
            uploaded_by INTEGER,
            uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (uploaded_by) REFERENCES bot_owners (owner_id)
        )`);

        // Script purchases table
        db.run(`CREATE TABLE IF NOT EXISTS script_purchases (
            purchase_id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            user_name TEXT,
            payment_proof TEXT,
            status TEXT DEFAULT 'pending',
            approved_by INTEGER DEFAULT NULL,
            approved_at DATETIME DEFAULT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users (user_id),
            FOREIGN KEY (approved_by) REFERENCES bot_owners (owner_id)
        )`);

        // Insert main owner
        db.run("INSERT OR IGNORE INTO bot_owners (owner_id, username, first_name, added_by) VALUES (?, ?, ?, ?)", 
               [config.OWNER_ID, 'iniguwa', 'Developer', config.OWNER_ID]);
    });
}

// Helper functions
function getUser(userId) {
    return new Promise((resolve, reject) => {
        db.get("SELECT * FROM users WHERE user_id = ?", [userId], (err, row) => {
            if (err) reject(err);
            resolve(row);
        });
    });
}

function isUserOwner(userId) {
    return new Promise((resolve, reject) => {
        db.get("SELECT * FROM bot_owners WHERE owner_id = ?", [userId], (err, row) => {
            if (err) reject(err);
            resolve(!!row);
        });
    });
}

function getAllOwners() {
    return new Promise((resolve, reject) => {
        db.all("SELECT owner_id, username, first_name, added_at FROM bot_owners ORDER BY added_at", (err, rows) => {
            if (err) reject(err);
            resolve(rows);
        });
    });
}

function addOwner(userId, username, firstName, addedBy) {
    return new Promise((resolve, reject) => {
        db.run("INSERT OR IGNORE INTO bot_owners (owner_id, username, first_name, added_by) VALUES (?, ?, ?, ?)", 
               [userId, username, firstName, addedBy], function(err) {
            if (err) reject(err);
            resolve(this.changes);
        });
    });
}

function removeOwner(userId) {
    return new Promise((resolve, reject) => {
        db.run("DELETE FROM bot_owners WHERE owner_id = ? AND owner_id != ?", [userId, config.OWNER_ID], function(err) {
            if (err) reject(err);
            resolve(this.changes);
        });
    });
}

function getAllUsers() {
    return new Promise((resolve, reject) => {
        db.all("SELECT user_id FROM users", (err, rows) => {
            if (err) reject(err);
            resolve(rows);
        });
    });
}

function getAllUsersWithInfo() {
    return new Promise((resolve, reject) => {
        db.all("SELECT user_id, username, first_name, daily_limit, bonus_limit FROM users", (err, rows) => {
            if (err) reject(err);
            resolve(rows);
        });
    });
}

function createUser(userId, username, firstName) {
    return new Promise((resolve, reject) => {
        db.run("INSERT OR IGNORE INTO users (user_id, username, first_name) VALUES (?, ?, ?)", 
               [userId, username, firstName], function(err) {
            if (err) reject(err);
            resolve(this.lastID);
        });
    });
}

function updateUserLimit(userId, dailyLimit, bonusLimit) {
    return new Promise((resolve, reject) => {
        db.run("UPDATE users SET daily_limit = ?, bonus_limit = ? WHERE user_id = ?", 
               [dailyLimit, bonusLimit, userId], (err) => {
            if (err) reject(err);
            resolve();
        });
    });
}

function updateAllUsersBonusLimit(amount) {
    return new Promise((resolve, reject) => {
        db.run("UPDATE users SET bonus_limit = bonus_limit + ?", [amount], function(err) {
            if (err) reject(err);
            resolve(this.changes);
        });
    });
}

function getTotalUsers() {
    return new Promise((resolve, reject) => {
        db.get("SELECT COUNT(*) as count FROM users", (err, row) => {
            if (err) reject(err);
            resolve(row.count);
        });
    });
}

function getTotalGroups() {
    return new Promise((resolve, reject) => {
        db.get("SELECT COUNT(*) as count FROM groups", (err, row) => {
            if (err) reject(err);
            resolve(row.count);
        });
    });
}

function getTotalGacha() {
    return new Promise((resolve, reject) => {
        db.get("SELECT COUNT(*) as count FROM gacha_history", (err, row) => {
            if (err) reject(err);
            resolve(row.count);
        });
    });
}

function getItems(limit = 10, offset = 0) {
    return new Promise((resolve, reject) => {
        db.all("SELECT * FROM items ORDER BY item_id LIMIT ? OFFSET ?", [limit, offset], (err, rows) => {
            if (err) reject(err);
            resolve(rows);
        });
    });
}

function getTotalItems() {
    return new Promise((resolve, reject) => {
        db.get("SELECT COUNT(*) as count FROM items", (err, row) => {
            if (err) reject(err);
            resolve(row.count);
        });
    });
}

function getItemById(itemId) {
    return new Promise((resolve, reject) => {
        db.get("SELECT * FROM items WHERE item_id = ?", [itemId], (err, row) => {
            if (err) reject(err);
            resolve(row);
        });
    });
}

function deleteItemById(itemId) {
    return new Promise((resolve, reject) => {
        db.run("DELETE FROM items WHERE item_id = ?", [itemId], function(err) {
            if (err) reject(err);
            resolve(this.changes);
        });
    });
}

function getGachaHistory(userId, limit = 10) {
    return new Promise((resolve, reject) => {
        db.all("SELECT * FROM gacha_history WHERE user_id = ? ORDER BY obtained_at DESC LIMIT ?", 
               [userId, limit], (err, rows) => {
            if (err) reject(err);
            resolve(rows);
        });
    });
}

function addGachaHistory(userId, itemName, rarity, fileId = null, fileType = null) {
    return new Promise((resolve, reject) => {
        db.run("INSERT INTO gacha_history (user_id, item_name, rarity, file_id, file_type) VALUES (?, ?, ?, ?, ?)", 
               [userId, itemName, rarity, fileId, fileType], function(err) {
            if (err) reject(err);
            
            // Update total gacha user
            db.run("UPDATE users SET total_gacha = total_gacha + 1 WHERE user_id = ?", [userId]);
            resolve(this.lastID);
        });
    });
}

function getRandomItem() {
    return new Promise(async (resolve, reject) => {
        try {
            const items = await getItems();
            if (items.length === 0) {
                reject(new Error('Tidak ada item di database'));
                return;
            }

            // Probability berdasarkan rarity
            const probabilityMap = {
                'common': 60,   // 60%
                'epic': 30,     // 30%  
                'legend': 10    // 10%
            };

            const randomValue = Math.random() * 100;
            let cumulativeProbability = 0;

            // Pilih rarity berdasarkan probability
            let selectedRarity = 'common'; // default
            for (const rarity in probabilityMap) {
                cumulativeProbability += probabilityMap[rarity];
                if (randomValue <= cumulativeProbability) {
                    selectedRarity = rarity;
                    break;
                }
            }

            // Filter items dengan rarity yang terpilih
            const filteredItems = items.filter(item => item.rarity === selectedRarity);
            
            if (filteredItems.length === 0) {
                // Fallback ke item random jika tidak ada item dengan rarity terpilih
                const randomIndex = Math.floor(Math.random() * items.length);
                resolve(items[randomIndex]);
                return;
            }

            // Pilih item random dari rarity yang terpilih
            const randomIndex = Math.floor(Math.random() * filteredItems.length);
            resolve(filteredItems[randomIndex]);
            
        } catch (error) {
            reject(error);
        }
    });
}

function resetDailyLimits() {
    db.run("UPDATE users SET daily_limit = 5");
}

// Script Helper functions
function getScriptFiles() {
    return new Promise((resolve, reject) => {
        db.all("SELECT * FROM script_files ORDER BY uploaded_at DESC", (err, rows) => {
            if (err) reject(err);
            resolve(rows);
        });
    });
}

function addScriptFile(fileName, fileType, telegramFileId, fileSize, uploadedBy) {
    return new Promise((resolve, reject) => {
        db.run("INSERT INTO script_files (file_name, file_type, telegram_file_id, file_size, uploaded_by) VALUES (?, ?, ?, ?, ?)", 
               [fileName, fileType, telegramFileId, fileSize, uploadedBy], function(err) {
            if (err) reject(err);
            resolve(this.lastID);
        });
    });
}

function addPurchaseRequest(userId, userName, paymentProof) {
    return new Promise((resolve, reject) => {
        db.run("INSERT INTO script_purchases (user_id, user_name, payment_proof) VALUES (?, ?, ?)", 
               [userId, userName, paymentProof], function(err) {
            if (err) reject(err);
            resolve(this.lastID);
        });
    });
}

function getPendingPurchases() {
    return new Promise((resolve, reject) => {
        db.all("SELECT * FROM script_purchases WHERE status = 'pending' ORDER BY created_at DESC", (err, rows) => {
            if (err) reject(err);
            resolve(rows);
        });
    });
}

function updatePurchaseStatus(purchaseId, status, approvedBy = null) {
    return new Promise((resolve, reject) => {
        const query = status === 'approved' 
            ? "UPDATE script_purchases SET status = ?, approved_by = ?, approved_at = CURRENT_TIMESTAMP WHERE purchase_id = ?"
            : "UPDATE script_purchases SET status = ? WHERE purchase_id = ?";
        
        const params = status === 'approved' 
            ? [status, approvedBy, purchaseId]
            : [status, purchaseId];
            
        db.run(query, params, function(err) {
            if (err) reject(err);
            resolve(this.changes);
        });
    });
}

function getPurchase(purchaseId) {
    return new Promise((resolve, reject) => {
        db.get("SELECT * FROM script_purchases WHERE purchase_id = ?", [purchaseId], (err, row) => {
            if (err) reject(err);
            resolve(row);
        });
    });
}

// Fungsi untuk mengirim notifikasi ke semua user
async function sendNotificationToAllUsers(messageText, ctx) {
    try {
        const allUsers = await getAllUsers();
        let successCount = 0;
        let failedCount = 0;
        
        for (const user of allUsers) {
            try {
                await ctx.telegram.sendMessage(
                    user.user_id, 
                    '```\n' + messageText + '\n```', 
                    { parse_mode: 'MarkdownV2' }
                );
                successCount++;
                
                // Delay untuk hindari rate limit
                await new Promise(resolve => setTimeout(resolve, 100));
            } catch (error) {
                failedCount++;
                console.log(`Gagal kirim notifikasi ke user ${user.user_id}:`, error.message);
            }
        }
        
        console.log(`Notifikasi berhasil dikirim: ${successCount} sukses, ${failedCount} gagal`);
        return { successCount, failedCount };
    } catch (error) {
        console.log('Error mengirim notifikasi:', error);
        return { successCount: 0, failedCount: allUsers.length };
    }
}

// Schedule reset daily limits every day
setInterval(resetDailyLimits, 24 * 60 * 60 * 1000);

// Middleware untuk cek user
bot.use(async (ctx, next) => {
    if (ctx.from) {
        await createUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    }
    return next();
});

// Middleware untuk cek owner
bot.use(async (ctx, next) => {
    if (ctx.message && ctx.message.text && ctx.message.text.startsWith('/')) {
        const command = ctx.message.text.split(' ')[0];
        
        // Cek jika command owner-only
        const ownerCommands = ['/additem', '/deleteitem', '/dellitem', '/addlimit', '/addlimitall', '/dellimit', '/reedemcode', 
                              '/broadcast', '/stats', '/backup', '/addowner', '/dellowner', '/listowners',
                              '/ownermenu', '/addsc'];
        
        if (ownerCommands.includes(command)) {
            const isOwner = await isUserOwner(ctx.from.id);
            if (!isOwner) {
                await ctx.reply('```\n❌ Hanya owner yang bisa menggunakan command ini!\n```', { parse_mode: 'MarkdownV2' });
                return;
            }
        }
    }
    return next();
});

// ================= SISTEM ADDITEM OTOMATIS BARU =================
// State untuk menyimpan mode additem user
const addItemMode = new Map();

// Command untuk mengaktifkan mode additem
bot.command('additem', async (ctx) => {
    const args = ctx.message.text.split(' ');
    
    if (args.length < 2) {
        await ctx.reply('```\n📦 SISTEM ADDITEM OTOMATIS\n\nFormat: /additem rarity\n\nContoh:\n/additem common\n/additem epic\n/additem legend\n\nSetelah ini, kirim file apapun akan otomatis ditambahkan sebagai item!\n\nUntuk nonaktifkan: /additem off\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    const rarity = args[1].toLowerCase();
    
    if (rarity === 'off') {
        addItemMode.delete(ctx.from.id);
        await ctx.reply('```\n❌ MODE ADDITEM DINONAKTIFKAN\n\nFile yang dikirim tidak akan otomatis ditambahkan sebagai item.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    if (!['common', 'epic', 'legend'].includes(rarity)) {
        await ctx.reply('```\n❌ RARITY TIDAK VALID!\n\nGunakan: common, epic, atau legend\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    // Aktifkan mode additem untuk user ini
    addItemMode.set(ctx.from.id, {
        rarity: rarity,
        activatedAt: Date.now()
    });
    
    await ctx.reply(`\`\`\`\n✅ MODE ADDITEM DIAKTIFKAN!\n\nRarity: ${rarity.toUpperCase()}\n\nSekarang semua file yang Anda kirim akan otomatis ditambahkan sebagai item!\n\n• Kirim foto, video, document, dll\n• Nama item = nama file\n• Rarity: ${rarity.toUpperCase()}\n\nNonaktifkan dengan: /additem off\n\`\`\``, { parse_mode: 'MarkdownV2' });
});

// Handler untuk semua file - OTOMATIS ADD ITEM
bot.on(['photo', 'video', 'document', 'animation', 'sticker'], async (ctx) => {
    const userId = ctx.from.id;
    
    // Cek jika user dalam mode additem
    if (!addItemMode.has(userId)) {
        return; // Biarkan file biasa tidak diproses
    }
    
    const mode = addItemMode.get(userId);
    const rarity = mode.rarity;
    
    let fileId, fileName, fileType, fileSize;
    
    // Deteksi tipe file
    if (ctx.message.photo) {
        fileId = ctx.message.photo[ctx.message.photo.length - 1].file_id;
        fileType = 'photo';
        fileName = `photo_${Date.now()}.jpg`;
    } else if (ctx.message.video) {
        fileId = ctx.message.video.file_id;
        fileType = 'video';
        fileName = ctx.message.video.file_name || `video_${Date.now()}.mp4`;
        fileSize = ctx.message.video.file_size;
    } else if (ctx.message.document) {
        fileId = ctx.message.document.file_id;
        fileType = 'document';
        fileName = ctx.message.document.file_name || `document_${Date.now()}.bin`;
        fileSize = ctx.message.document.file_size;
    } else if (ctx.message.animation) {
        fileId = ctx.message.animation.file_id;
        fileType = 'animation';
        fileName = `animation_${Date.now()}.gif`;
    } else if (ctx.message.sticker) {
        fileId = ctx.message.sticker.file_id;
        fileType = 'sticker';
        fileName = `sticker_${Date.now()}.webp`;
    }
    
    // Generate item name dari file name
    let itemName = path.basename(fileName, path.extname(fileName))
        .replace(/[^a-zA-Z0-9\s]/g, ' ')
        .trim();
    
    if (!itemName) {
        itemName = `Item_${Date.now()}`;
    }
    
    try {
        // Cek apakah item sudah ada
        const existingItem = await new Promise((resolve, reject) => {
            db.get("SELECT * FROM items WHERE item_name = ?", [itemName], (err, row) => {
                if (err) reject(err);
                resolve(row);
            });
        });
        
        if (existingItem) {
            // Jika item sudah ada, tambah angka unik
            let counter = 1;
            let newItemName = itemName;
            
            while (true) {
                const checkItem = await new Promise((resolve, reject) => {
                    db.get("SELECT * FROM items WHERE item_name = ?", [newItemName], (err, row) => {
                        if (err) reject(err);
                        resolve(row);
                    });
                });
                
                if (!checkItem) break;
                
                counter++;
                newItemName = `${itemName}_${counter}`;
                
                if (counter > 100) {
                    throw new Error('Terlalu banyak item dengan nama serupa');
                }
            }
            
            itemName = newItemName;
        }
        
        // Insert ke database
        await new Promise((resolve, reject) => {
            db.run("INSERT INTO items (item_name, rarity, file_id, file_type) VALUES (?, ?, ?, ?)", 
                   [itemName, rarity, fileId, fileType], function(err) {
                if (err) reject(err);
                resolve(this.lastID);
            });
        });
        
        // Kirim konfirmasi
        await ctx.reply(`\`\`\`\n✅ ITEM BERHASIL DITAMBAHKAN!\n\nNama: ${itemName}\nRarity: ${rarity.toUpperCase()}\nTipe: ${fileType}\n\nItem sekarang tersedia di gacha!\n\`\`\``, { parse_mode: 'MarkdownV2' });
        
        console.log(`Item added: ${itemName} (${rarity}) by user ${userId}`);
        
    } catch (error) {
        console.log('Error auto add item:', error);
        await ctx.reply('```\n❌ GAGAL MENAMBAHKAN ITEM!\n\nSilakan coba lagi.\n```', { parse_mode: 'MarkdownV2' });
    }
});

// Fungsi cek member channel - DIPERBAIKI
async function isUserInChannel(userId) {
    try {
        const member = await bot.telegram.getChatMember(`@${config.CHANNEL_USERNAME}`, userId);
        return member.status !== 'left';
    } catch (error) {
        console.log('Error checking channel membership:', error.message);
        return false; // Kembalikan false jika ada error
    }
}

// Fungsi untuk mengirim audio
async function sendStartAudio(ctx) {
    try {
        await ctx.replyWithAudio(
            config.START_AUDIO_URL,
            {
                caption: '🎵 Selamat datang di Bot Gacha!',
                parse_mode: 'Markdown'
            }
        );
    } catch (error) {
        console.log('Error sending audio:', error.message);
        // Jika gagal kirim audio, lanjutkan tanpa audio
    }
}

// Command handlers
bot.start(async (ctx) => {
    const isMember = await isUserInChannel(ctx.from.id);
    
    if (!isMember) {
        await ctx.reply(
            `❌ Anda harus bergabung dengan channel @${config.CHANNEL_USERNAME} terlebih dahulu untuk menggunakan bot ini!\n\n` +
            `Silakan join channel dan klik tombol "Sudah Join" di bawah.`,
            Markup.inlineKeyboard([
                [Markup.button.url(`Join @${config.CHANNEL_USERNAME}`, `https://t.me/${config.CHANNEL_USERNAME}`)],
                [Markup.button.callback('✅ Sudah Join', 'check_join')]
            ])
        );
        return;
    }
    
    // Kirim audio selamat datang
    await sendStartAudio(ctx);
    
    // Tampilkan menu utama setelah audio
    await showMainMenu(ctx);
});

bot.action('check_join', async (ctx) => {
    await ctx.answerCbQuery();
    const isMember = await isUserInChannel(ctx.from.id);
    
    if (!isMember) {
        await ctx.reply(
            `❌ Anda masih belum bergabung dengan channel @${config.CHANNEL_USERNAME}!\n\n` +
            `Silakan join channel terlebih dahulu dengan klik tombol di bawah.`,
            Markup.inlineKeyboard([
                [Markup.button.url(`Join @${config.CHANNEL_USERNAME}`, `https://t.me/${config.CHANNEL_USERNAME}`)],
                [Markup.button.callback('🔄 Cek Lagi', 'check_join')]
            ])
        );
        return;
    }
    
    await ctx.reply('✅ Terima kasih telah bergabung! Sekarang Anda bisa menggunakan bot ini.');
    
    // Kirim audio selamat datang
    await sendStartAudio(ctx);
    
    await showMainMenu(ctx);
});

async function showMainMenu(ctx) {
  const user = await getUser(ctx.from.id);
  const totalUsers = await getTotalUsers();
  const totalGroups = await getTotalGroups();

  const welcomeMessage = `sᴇʟᴀᴍᴀᴛ ᴅᴀᴛᴀɴɢ ᴅɪ ʙᴏᴛ ɢᴀᴄʜᴀ ᴘʀᴇᴍɪᴜᴍ
╭───────────────╾
│  ├─ ᴀᴜᴛʜᴏʀ: ${config.DEVELOPER_USERNAME}
│  ├─ ʟɪᴍɪᴛ ɢᴀᴄʜᴀ: ${user.daily_limit + user.bonus_limit}
│  ├─ ʙᴏɴᴜs ᴋᴀᴍᴜ: ${user.bonus_limit}
│  ├─ ᴘᴇɴɢɢᴜɴᴀ ʙᴏᴛ: ${totalUsers}
│  └─ ᴛᴏᴛᴀʟ ɢʀᴜʙ: ${totalGroups}
╰────────────────╾
╭────────────────╾
│
├ /ɢᴀᴄʜᴀ ☇ ɢᴀᴄʜᴀ ʀᴀɴᴅᴏᴍ
├ /ʜɪsᴛᴏʀʏ ☇ ᴄᴇᴋ ʜɪsᴛᴏʀʏ ɢᴀᴄʜᴀ
├ /ʟɪsᴛɪᴛᴇᴍ ☇ ᴅᴀғᴛᴀʀ ɪᴛᴇᴍ ɢᴀᴄʜᴀ
├ /ᴍʏsᴛᴀᴛ ☇ ɪɴғᴏ ᴋᴀᴍᴜ
├ /ʟᴇᴀᴅᴇʀʙᴏᴀʀᴅ ☇ ᴛᴏᴘ ɢᴀᴄʜᴀ
├ /ʙᴜʏsᴄʀɪᴘᴛ ☇ ʙᴜʏ ᴏᴛᴏᴍᴀᴛɪs
╰────────────────╾
ɪɴᴠɪᴛᴇ ᴛᴇᴍᴀɴ ᴅᴀɴ ᴅᴀᴘᴀᴛᴋᴀɴ ʙᴏɴᴜs 𝟷x ɢᴀᴄʜᴀ
ᴀᴅᴅ ʙᴏᴛ ᴋᴇ ɢʀᴜʙ ʙᴏɴᴜs 𝟷x ɢᴀᴄʜᴀ`;

  const keyboard = Markup.inlineKeyboard([
    [Markup.button.callback('ɪɴᴠɪᴛᴇ ᴛᴇᴍᴀɴ', 'invite_friend'), Markup.button.callback('ᴀᴅᴅ ʙᴏᴛ ᴋᴇ ɢʀᴜʙ', 'add_to_group')],
    [Markup.button.url('ᴄʜᴀɴɴᴇʟ', 'https://t.me/alvocadp')],
    [Markup.button.callback('ᴏᴡɴᴇʀ ᴍᴇɴᴜ', 'owner_menu'), Markup.button.url('ᴅᴇᴠᴇʟᴏᴘᴇʀ', 'https://t.me/iniguwa')]
  ]);

  try {
    // kirim dengan foto + format kode
    await ctx.replyWithPhoto(
      { url: 'https://files.catbox.moe/ha3i9d.png' },
      {
        caption: '```\n' + welcomeMessage + '\n```',
        parse_mode: 'MarkdownV2',
        reply_markup: keyboard.reply_markup
      }
    );
  } catch (photoError) {
    console.log('Error sending photo, fallback to text:', photoError.message);
    try {
      await ctx.reply('```\n' + welcomeMessage + '\n```', {
        parse_mode: 'MarkdownV2',
        reply_markup: keyboard.reply_markup
      });
    } catch (textError) {
      console.log('Error sending text message:', textError.message);
      await ctx.reply(
        '```\n' + welcomeMessage + '\n```',
        { parse_mode: 'MarkdownV2', reply_markup: keyboard.reply_markup }
      );
    }
  }
}

// Middleware untuk cek channel membership sebelum command - DIPERBAIKI
bot.use(async (ctx, next) => {
    if (ctx.message && ctx.message.text && ctx.message.text.startsWith('/')) {
        const command = ctx.message.text.split(' ')[0];
        
        // Skip check untuk start command
        if (command === '/start') {
            return next();
        }
        
        // Skip check untuk owner commands (biarkan owner bisa akses tanpa join channel)
        const ownerCommands = ['/additem', '/deleteitem', '/dellitem', '/addlimit', '/addlimitall', '/dellimit', '/reedemcode', 
                              '/broadcast', '/stats', '/backup', '/addowner', '/dellowner', '/listowners',
                              '/ownermenu', '/addsc'];
        if (ownerCommands.includes(command)) {
            const isOwner = await isUserOwner(ctx.from.id);
            if (isOwner) {
                return next();
            }
        }
        
        const isMember = await isUserInChannel(ctx.from.id);
        if (!isMember) {
            await ctx.reply(
                `❌ Anda harus bergabung dengan channel @${config.CHANNEL_USERNAME} terlebih dahulu!\n\n` +
                `Silakan join channel dan klik tombol "Sudah Join" di bawah.`,
                Markup.inlineKeyboard([
                    [Markup.button.url(`Join @${config.CHANNEL_USERNAME}`, `https://t.me/${config.CHANNEL_USERNAME}`)],
                    [Markup.button.callback('✅ Sudah Join', 'check_join')]
                ])
            );
            return;
        }
    }
    return next();
});

// Fungsi untuk menampilkan animasi loading gacha
async function showGachaAnimation(ctx, user) {
    const animationStages = [
        { text: "🎰 Menyiapkan Hadiah Gacha.\n▒▒▒▒▒▒▒▒▒▒ 0%", delay: 500 },
        { text: "🎰 Menyiapkan Hadiah Gacha..\n████▒▒▒▒▒▒ 40%", delay: 600 },
        { text: "🎰 Menyiapkan Hadiah Gacha...\n██████▒▒▒▒ 70%", delay: 700 },
        { text: "🎰 Menyiapkan Hadiah Gacha....\n██████████ 100%", delay: 800 }
    ];
    let animationMessage;
    
    try {
        // Kirim pesan animasi pertama
        animationMessage = await ctx.reply('```\n' + animationStages[0].text + '\n```', { 
            parse_mode: 'MarkdownV2' 
        });
        
        // Update animasi secara bertahap
        for (let i = 1; i < animationStages.length; i++) {
            await new Promise(resolve => setTimeout(resolve, animationStages[i].delay));
            
            try {
                await ctx.telegram.editMessageText(
                    ctx.chat.id,
                    animationMessage.message_id,
                    null,
                    '```\n' + animationStages[i].text + '\n```',
                    { parse_mode: 'MarkdownV2' }
                );
            } catch (editError) {
                // Jika gagal edit, lanjutkan saja
                console.log('Gagal mengedit pesan animasi:', editError.message);
            }
        }
        
        // Delay akhir sebelum menampilkan hasil
        await new Promise(resolve => setTimeout(resolve, 1000));
        
    } catch (error) {
        console.log('Error dalam animasi gacha:', error);
    }
    
    return animationMessage;
}

// ================= GACHA COMMAND DENGAN COOLDOWN =================
bot.command('gacha', async (ctx) => {
    const userId = ctx.from.id;
    
    // Cek cooldown
    const now = Date.now();
    const userCooldown = gachaCooldown.get(userId);
    
    if (userCooldown && now - userCooldown < config.GACHA_COOLDOWN) {
        const remainingTime = config.GACHA_COOLDOWN - (now - userCooldown);
        const remainingSeconds = Math.ceil(remainingTime / 1000);
        
        await ctx.reply(`\`\`\`\n🕐 TUNGGU ${remainingSeconds} DETIK SEBELUM GACHA LAGI!\n\nSilakan tunggu ${remainingSeconds} detik sebelum melakukan gacha lagi.\n\`\`\``, { parse_mode: 'MarkdownV2' });
        return;
    }
    
    const user = await getUser(userId);
    
    // Cek limit user
    const totalLimit = user.daily_limit + user.bonus_limit;
    if (totalLimit <= 0) {
        await ctx.reply('```\n❌ LIMIT GACHA ANDA HABIS!\n\nLimit harian: ' + user.daily_limit + '/5\nBonus limit: ' + user.bonus_limit + '\n\nLimit akan direset setiap hari pukul 00:00 WIB.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    // Set cooldown
    gachaCooldown.set(userId, now);
    
    // Tampilkan animasi loading
    const animationMessage = await showGachaAnimation(ctx, user);
    
    try {
        // Dapatkan item random
        const item = await getRandomItem();
        
        // Kurangi limit (prioritas bonus limit dulu)
        let newDailyLimit = user.daily_limit;
        let newBonusLimit = user.bonus_limit;
        
        if (user.bonus_limit > 0) {
            newBonusLimit = user.bonus_limit - 1;
        } else {
            newDailyLimit = user.daily_limit - 1;
        }
        
        await updateUserLimit(userId, newDailyLimit, newBonusLimit);
        
        // Simpan ke history
        await addGachaHistory(userId, item.item_name, item.rarity, item.file_id, item.file_type);
        
        // Hapus pesan animasi
        try {
            if (animationMessage) {
                await ctx.deleteMessage(animationMessage.message_id);
            }
        } catch (deleteError) {
            console.log('Gagal hapus pesan animasi:', deleteError.message);
        }
        
        // Tampilkan hasil gacha
        const rarityIcons = {
            'common': '⚪',
            'epic': '🟣', 
            'legend': '🟡'
        };
        
        let resultMessage = `🎉 SELAMAT! ANDA MENDAPATKAN:\n\n`;
        resultMessage += `${rarityIcons[item.rarity]} ${item.item_name}\n`;
        resultMessage += `🏷️ Rarity: ${item.rarity.toUpperCase()}\n\n`;
        resultMessage += `📊 SISA LIMIT:\n`;
        resultMessage += `• Harian: ${newDailyLimit}/5\n`;
        resultMessage += `• Bonus: ${newBonusLimit}\n`;
        resultMessage += `• Total: ${newDailyLimit + newBonusLimit}\n\n`;
        resultMessage += `🕐 Tunggu 20 detik sebelum gacha lagi.`;
        
        // Kirim hasil berdasarkan tipe file
        if (item.file_id && item.file_type) {
            try {
                switch (item.file_type) {
                    case 'photo':
                        await ctx.replyWithPhoto(item.file_id, {
                            caption: '```\n' + resultMessage + '\n```',
                            parse_mode: 'MarkdownV2'
                        });
                        break;
                    case 'video':
                        await ctx.replyWithVideo(item.file_id, {
                            caption: '```\n' + resultMessage + '\n```',
                            parse_mode: 'MarkdownV2'
                        });
                        break;
                    case 'document':
                        await ctx.replyWithDocument(item.file_id, {
                            caption: '```\n' + resultMessage + '\n```',
                            parse_mode: 'MarkdownV2'
                        });
                        break;
                    case 'animation':
                        await ctx.replyWithAnimation(item.file_id, {
                            caption: '```\n' + resultMessage + '\n```',
                            parse_mode: 'MarkdownV2'
                        });
                        break;
                    case 'sticker':
                        await ctx.replyWithSticker(item.file_id);
                        await ctx.reply('```\n' + resultMessage + '\n```', { parse_mode: 'MarkdownV2' });
                        break;
                    default:
                        await ctx.reply('```\n' + resultMessage + '\n```', { parse_mode: 'MarkdownV2' });
                }
            } catch (mediaError) {
                console.log('Error kirim media:', mediaError);
                // Fallback ke pesan teks
                await ctx.reply('```\n' + resultMessage + '\n```', { parse_mode: 'MarkdownV2' });
            }
        } else {
            await ctx.reply('```\n' + resultMessage + '\n```', { parse_mode: 'MarkdownV2' });
        }
        
    } catch (error) {
        console.log('Error gacha command:', error);
        
        // Hapus cooldown jika error
        gachaCooldown.delete(userId);
        
        // Hapus pesan animasi jika ada error
        try {
            if (animationMessage) {
                await ctx.deleteMessage(animationMessage.message_id);
            }
        } catch (deleteError) {
            // Ignore error delete
        }
        
        await ctx.reply('```\n❌ TERJADI ERROR SAAT MELAKUKAN GACHA!\n\nSilakan coba lagi beberapa saat.\n```', { parse_mode: 'MarkdownV2' });
    }
});

// ================= OTHER COMMANDS =================
bot.command('history', async (ctx) => {
    const userId = ctx.from.id;
    const history = await getGachaHistory(userId, 10);
    
    if (history.length === 0) {
        await ctx.reply('```\n📜 Riwayat Gacha\n\nBelum ada riwayat gacha.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    let historyText = `📜 RIWAYAT GACHA TERAKHIR\n\n`;
    historyText += `Total gacha: ${history.length} dari 10 terakhir\n\n`;
    
    history.forEach((record, index) => {
        const time = moment(record.obtained_at).format('DD/MM HH:mm');
        historyText += `${index + 1}. ${record.item_name} (${record.rarity}) - ${time}\n`;
    });
    
    await ctx.reply('```\n' + historyText + '\n```', { parse_mode: 'MarkdownV2' });
});

bot.command('listitem', async (ctx) => {
    const args = ctx.message.text.split(' ');
    let page = 1;
    
    if (args.length > 1 && !isNaN(args[1])) {
        page = parseInt(args[1]);
    }
    
    const limit = 10;
    const offset = (page - 1) * limit;
    
    try {
        const items = await getItems(limit, offset);
        const totalItems = await getTotalItems();
        const totalPages = Math.ceil(totalItems / limit);
        
        if (items.length === 0) {
            await ctx.reply('```\n📋 Daftar Item\n\nBelum ada item di database.\n```', { parse_mode: 'MarkdownV2' });
            return;
        }
        
        let itemsText = `📋 DAFTAR ITEM GACHA - HALAMAN ${page}/${totalPages}\n\n`;
        itemsText += `Total item: ${totalItems}\n\n`;
        
        items.forEach((item, index) => {
            const itemNumber = offset + index + 1;
            itemsText += `${itemNumber}. ${item.item_name} (${item.rarity})\n`;
        });
        
        // Tambahkan navigasi jika ada lebih dari 1 halaman
        const keyboard = [];
        
        if (totalPages > 1) {
            if (page > 1) {
                keyboard.push([Markup.button.callback('⬅️ Sebelumnya', `list_page_${page - 1}`)]);
            }
            
            if (page < totalPages) {
                if (keyboard.length > 0) {
                    keyboard[0].push(Markup.button.callback('Selanjutnya ➡️', `list_page_${page + 1}`));
                } else {
                    keyboard.push([Markup.button.callback('Selanjutnya ➡️', `list_page_${page + 1}`)]);
                }
            }
        }
        
        itemsText += `\nHapus item dengan: /dellitem nomor\nContoh: /dellitem 1`;
        
        if (keyboard.length > 0) {
            await ctx.reply('```\n' + itemsText + '\n```', {
                parse_mode: 'MarkdownV2',
                reply_markup: { inline_keyboard: keyboard }
            });
        } else {
            await ctx.reply('```\n' + itemsText + '\n```', { parse_mode: 'MarkdownV2' });
        }
        
    } catch (error) {
        console.log('Error listitem:', error);
        await ctx.reply('```\n❌ GAGAL MENDAPATKAN DAFTAR ITEM!\n\nSilakan coba lagi.\n```', { parse_mode: 'MarkdownV2' });
    }
});

bot.command('mystat', async (ctx) => {
    const userId = ctx.from.id;
    const user = await getUser(userId);
    const totalGacha = await db.get("SELECT COUNT(*) as count FROM gacha_history WHERE user_id = ?", [userId]);
    const todayGacha = await db.get("SELECT COUNT(*) as count FROM gacha_history WHERE user_id = ? AND DATE(obtained_at) = DATE('now')", [userId]);
    
    const statText = `📊 STATISTIK ANDA\n\n👤 User: ${ctx.from.first_name}\n🆔 User ID: ${userId}\n📅 Bergabung: ${moment(user.joined_at).format('DD/MM/YYYY')}\n\n🎰 Total Gacha: ${totalGacha.count}\n🎰 Gacha Hari Ini: ${todayGacha.count}\n\n📊 Limit Harian: ${user.daily_limit}/5\n🎁 Bonus Limit: ${user.bonus_limit}\n💰 Total Limit: ${user.daily_limit + user.bonus_limit}`;
    
    await ctx.reply('```\n' + statText + '\n```', { parse_mode: 'MarkdownV2' });
});

bot.command('leaderboard', async (ctx) => {
    const topUsers = await new Promise((resolve, reject) => {
        db.all(`
            SELECT user_id, first_name, username, total_gacha 
            FROM users 
            WHERE total_gacha > 0 
            ORDER BY total_gacha DESC 
            LIMIT 10
        `, (err, rows) => {
            if (err) reject(err);
            resolve(rows);
        });
    });
    
    let leaderboardText = `🏆 LEADERBOARD TOP GACHA\n\n`;
    
    if (topUsers.length === 0) {
        leaderboardText += `Belum ada user yang melakukan gacha.\n`;
    } else {
        topUsers.forEach((user, index) => {
            const medal = index === 0 ? '🥇' : index === 1 ? '🥈' : index === 2 ? '🥉' : `${index + 1}.`;
            const username = user.username ? `@${user.username}` : user.first_name;
            leaderboardText += `${medal} ${username} - ${user.total_gacha} gacha\n`;
        });
    }
    
    await ctx.reply('```\n' + leaderboardText + '\n```', { parse_mode: 'MarkdownV2' });
});

// ================= CLAIM REDEEM CODE COMMAND =================
bot.command('claim', async (ctx) => {
    const args = ctx.message.text.split(' ');
    if (args.length < 2) {
        await ctx.reply('```\nFormat: /claim KODE_REDEEM\n\nContoh: /claim WELCOME2024\n\nGunakan kode redeem untuk mendapatkan bonus limit gacha!\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    const code = args[1].toUpperCase();
    const userId = ctx.from.id;
    
    try {
        // Cek kode di database
        const redeemCode = await new Promise((resolve, reject) => {
            db.get("SELECT * FROM redeem_codes WHERE code = ?", [code], (err, row) => {
                if (err) reject(err);
                resolve(row);
            });
        });
        
        if (!redeemCode) {
            await ctx.reply('```\n❌ KODE REDEEM TIDAK DITEMUKAN!\n\nPastikan kode yang Anda masukkan benar.\n```', { parse_mode: 'MarkdownV2' });
            return;
        }
        
        if (redeemCode.used_by) {
            await ctx.reply('```\n❌ KODE REDEEM SUDAH DIGUNAKAN!\n\nKode ini sudah tidak dapat digunakan lagi.\n```', { parse_mode: 'MarkdownV2' });
            return;
        }
        
        // Update kode sebagai digunakan
        await new Promise((resolve, reject) => {
            db.run("UPDATE redeem_codes SET used_by = ?, used_at = CURRENT_TIMESTAMP WHERE code = ?", 
                   [userId, code], function(err) {
                if (err) reject(err);
                resolve(this.changes);
            });
        });
        
        // Tambah bonus limit ke user
        const user = await getUser(userId);
        const newBonusLimit = user.bonus_limit + redeemCode.limit_bonus;
        await updateUserLimit(userId, user.daily_limit, newBonusLimit);
        
        await ctx.reply(`\`\`\`\n✅ KODE REDEEM BERHASIL DICLAIM!\n\nAnda mendapatkan ${redeemCode.limit_bonus} bonus limit gacha!\n\nBonus limit sekarang: ${newBonusLimit}\nTotal limit: ${user.daily_limit + newBonusLimit}\n\`\`\``, { parse_mode: 'MarkdownV2' });
        
    } catch (error) {
        console.log('Error claim redeem code:', error);
        await ctx.reply('```\n❌ TERJADI ERROR SAAT CLAIM KODE!\n\nSilakan coba lagi beberapa saat.\n```', { parse_mode: 'MarkdownV2' });
    }
});

// ================= INVITE FRIEND ACTION =================
bot.action('invite_friend', async (ctx) => {
    await ctx.answerCbQuery();
    
    const botInfo = await bot.telegram.getMe();
    const inviteLink = `https://t.me/${botInfo.username}?start=ref_${ctx.from.id}`;
    
    const message = `\`\`\`\n👥 INVITE TEMAN\n\nDapatkan bonus 1x limit gacha untuk setiap teman yang bergabung menggunakan link referral Anda!\n\nLink referral Anda:\n${inviteLink}\n\nCara menggunakan:\n1. Bagikan link di atas ke teman\n2. Teman klik link dan mulai bot\n3. Bonus akan otomatis ditambahkan!\n\`\`\``;
    
    await ctx.reply(message, { parse_mode: 'MarkdownV2' });
});

// ================= ADD TO GROUP ACTION =================  
bot.action('owner_menu', async (ctx) => {
    const isOwner = await isUserOwner(ctx.from.id);
    if (!isOwner) {
        await ctx.answerCbQuery('❌ Hanya owner yang bisa akses!', { show_alert: true });
        return;
    }
    
    await ctx.answerCbQuery();
    
    const ownerMenuText = `\`\`\`\n👑 OWNER MENU\n\n📊 /stats - Lihat statistik bot\n📢 /broadcast - Kirim pesan broadcast\n➕ /additem - Tambah item gacha\n🗑️ /dellitem - Hapus item gacha (pakai nomor)\n🎁 /reedemcode - Buat kode redeem\n📥 /backup - Backup database\n➕ /addlimit - Tambah limit user\n🌍 /addlimitall - Tambah limit semua user\n➖ /dellimit - Kurangi limit user\n➕ /addowner - Tambah owner\n➖ /dellowner - Hapus owner\n👥 /listowners - Daftar owner\n➕ /addsc - Tambah script\n\`\`\``;
    
    await ctx.reply(ownerMenuText, { parse_mode: 'MarkdownV2' });
});

// ================= PAGINATION HANDLER =================
bot.action(/list_page_(\d+)/, async (ctx) => {
    await ctx.answerCbQuery();
    
    const page = parseInt(ctx.match[1]);
    const limit = 10;
    const offset = (page - 1) * limit;
    
    try {
        const items = await getItems(limit, offset);
        const totalItems = await getTotalItems();
        const totalPages = Math.ceil(totalItems / limit);
        
        let itemsText = `📋 DAFTAR ITEM GACHA - HALAMAN ${page}/${totalPages}\n\n`;
        itemsText += `Total item: ${totalItems}\n\n`;
        
        items.forEach((item, index) => {
            const itemNumber = offset + index + 1;
            itemsText += `${itemNumber}. ${item.item_name} (${item.rarity})\n`;
        });
        
        // Tambahkan navigasi
        const keyboard = [];
        
        if (totalPages > 1) {
            if (page > 1) {
                keyboard.push([Markup.button.callback('⬅️ Sebelumnya', `list_page_${page - 1}`)]);
            }
            
            if (page < totalPages) {
                if (keyboard.length > 0) {
                    keyboard[0].push(Markup.button.callback('Selanjutnya ➡️', `list_page_${page + 1}`));
                } else {
                    keyboard.push([Markup.button.callback('Selanjutnya ➡️', `list_page_${page + 1}`)]);
                }
            }
        }
        
        itemsText += `\nHapus item dengan: /dellitem nomor\nContoh: /dellitem 1`;
        
        await ctx.editMessageText('```\n' + itemsText + '\n```', {
            parse_mode: 'MarkdownV2',
            reply_markup: { inline_keyboard: keyboard }
        });
        
    } catch (error) {
        console.log('Error pagination:', error);
        await ctx.answerCbQuery('Error loading page!', { show_alert: true });
    }
});

// ================= OWNER COMMANDS =================
bot.action('owner_menu', async (ctx) => {
    const isOwner = await isUserOwner(ctx.from.id);
    if (!isOwner) {
        await ctx.answerCbQuery('❌ Hanya owner yang bisa akses!', { show_alert: true });
        return;
    }
    
    await ctx.answerCbQuery();
    
    const ownerMenuText = `\`\`\`\n👑 OWNER MENU\n\n📊 /stats - Lihat statistik bot\n📢 /broadcast - Kirim pesan broadcast\n➕ /additem - Tambah item gacha\n🗑️ /dellitem - Hapus item gacha (pakai nomor)\n🎁 /reedemcode - Buat kode redeem\n📥 /backup - Backup database\n➕ /addlimit - Tambah limit user\n🌍 /addlimitall - Tambah limit semua user\n➖ /dellimit - Kurangi limit user\n➕ /addowner - Tambah owner\n➖ /dellowner - Hapus owner\n👥 /listowners - Daftar owner\n➕ /addsc - Tambah script\n\`\`\``;
    
    await ctx.reply(ownerMenuText, { parse_mode: 'MarkdownV2' });
});

// ================= OWNER COMMANDS =================

// Stats command
bot.command('stats', async (ctx) => {
    const totalUsers = await getTotalUsers();
    const totalGroups = await getTotalGroups();
    const totalGacha = await getTotalGacha();
    const totalItems = await db.get("SELECT COUNT(*) as count FROM items");
    
    const statsText = `\`\`\`\n📊 STATISTIK BOT\n\n👥 Total Users: ${totalUsers}\n👥 Total Groups: ${totalGroups}\n🎰 Total Gacha: ${totalGacha}\n📦 Total Items: ${totalItems.count}\n\n🕒 Uptime: ${Math.floor(process.uptime() / 60)} menit\n💾 Memory: ${Math.round(process.memoryUsage().heapUsed / 1024 / 1024)} MB\n\`\`\``;
    
    await ctx.reply(statsText, { parse_mode: 'MarkdownV2' });
});

// Broadcast command
bot.command('broadcast', async (ctx) => {
    const args = ctx.message.text.split(' ');
    if (args.length < 2) {
        await ctx.reply('```\nFormat: /broadcast PESAN_ANDA\n\nContoh: /broadcast Hai semua! Ada update baru nih...\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    const messageText = args.slice(1).join(' ');
    
    // Konfirmasi broadcast
    const confirmKeyboard = Markup.inlineKeyboard([
        [Markup.button.callback('✅ Ya, Kirim', `confirm_broadcast_${Buffer.from(messageText).toString('base64')}`)],
        [Markup.button.callback('❌ Batal', 'cancel_broadcast')]
    ]);
    
    await ctx.reply(
        `\`\`\`\n📢 KONFIRMASI BROADCAST\n\nPesan yang akan dikirim:\n${messageText}\n\nAnda yakin ingin mengirim broadcast ini ke semua user?\n\`\`\``,
        { 
            parse_mode: 'MarkdownV2',
            reply_markup: confirmKeyboard.reply_markup 
        }
    );
});

// Confirm broadcast action
bot.action(/confirm_broadcast_(.+)/, async (ctx) => {
    await ctx.answerCbQuery();
    
    const messageText = Buffer.from(ctx.match[1], 'base64').toString();
    
    await ctx.editMessageText('```\n📢 MENGIRIM BROADCAST...\n\nMohon tunggu, proses mungkin memakan waktu beberapa menit.\n```', { 
        parse_mode: 'MarkdownV2' 
    });
    
    const result = await sendNotificationToAllUsers(messageText, ctx);
    
    // Simpan history broadcast
    db.run("INSERT INTO broadcast_history (message_text, total_users, success_count, failed_count) VALUES (?, ?, ?, ?)", 
           [messageText, result.successCount + result.failedCount, result.successCount, result.failedCount]);
    
    await ctx.editMessageText(
        `\`\`\`\n✅ BROADCAST SELESAI!\n\n📊 Hasil:\n• Total user: ${result.successCount + result.failedCount}\n• Berhasil: ${result.successCount}\n• Gagal: ${result.failedCount}\n\nPesan: ${messageText}\n\`\`\``,
        { parse_mode: 'MarkdownV2' }
    );
});

// Cancel broadcast action
bot.action('cancel_broadcast', async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.editMessageText('```\n❌ BROADCAST DIBATALKAN\n\nTidak ada pesan yang dikirim.\n```', { parse_mode: 'MarkdownV2' });
});

// ================= DELETE ITEM BY NUMBER =================
bot.command('dellitem', async (ctx) => {
    const args = ctx.message.text.split(' ');
    if (args.length < 2) {
        await ctx.reply('```\nFormat: /dellitem NOMOR_ITEM\n\nContoh: /dellitem 1\n\nGunakan /listitem untuk melihat daftar item dan nomornya.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    const itemNumber = parseInt(args[1]);
    
    if (isNaN(itemNumber) || itemNumber <= 0) {
        await ctx.reply('```\n❌ NOMOR ITEM TIDAK VALID!\n\nGunakan angka positif untuk nomor item.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    try {
        const items = await getItems();
        
        if (itemNumber > items.length) {
            await ctx.reply('```\n❌ NOMOR ITEM TIDAK DITEMUKAN!\n\nGunakan /listitem untuk melihat daftar item yang tersedia.\n```', { parse_mode: 'MarkdownV2' });
            return;
        }
        
        const itemToDelete = items[itemNumber - 1];
        const itemId = itemToDelete.item_id;
        const itemName = itemToDelete.item_name;
        
        const result = await deleteItemById(itemId);
        
        if (result === 0) {
            await ctx.reply('```\n❌ GAGAL MENGHAPUS ITEM!\n\nItem mungkin sudah dihapus.\n```', { parse_mode: 'MarkdownV2' });
            return;
        }
        
        await ctx.reply(`\`\`\`\n✅ ITEM BERHASIL DIHAPUS!\n\nNomor: ${itemNumber}\nNama: ${itemName}\nRarity: ${itemToDelete.rarity}\n\nItem telah dihapus dari database.\n\`\`\``, { parse_mode: 'MarkdownV2' });
        
    } catch (error) {
        console.log('Error delete item by number:', error);
        await ctx.reply('```\n❌ GAGAL MENGHAPUS ITEM!\n\nSilakan coba lagi.\n```', { parse_mode: 'MarkdownV2' });
    }
});

// ================= ADD LIMIT ALL USERS =================
bot.command('addlimitall', async (ctx) => {
    const args = ctx.message.text.split(' ');
    if (args.length < 2) {
        await ctx.reply('```\nFormat: /addlimitall JUMLAH_LIMIT\n\nContoh: /addlimitall 5\n\nMenambahkan bonus limit ke SEMUA user yang terdaftar.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    const amount = parseInt(args[1]);
    
    if (isNaN(amount) || amount <= 0) {
        await ctx.reply('```\n❌ JUMLAH LIMIT TIDAK VALID!\n\nGunakan angka positif untuk jumlah limit.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    try {
        const totalUsers = await getTotalUsers();
        
        // Konfirmasi
        const confirmKeyboard = Markup.inlineKeyboard([
            [Markup.button.callback(`✅ Ya, Tambah ${amount} limit ke ${totalUsers} user`, `confirm_addlimitall_${amount}`)],
            [Markup.button.callback('❌ Batal', 'cancel_addlimitall')]
        ]);
        
        await ctx.reply(
            `\`\`\`\n🌍 KONFIRMASI TAMBAH LIMIT SEMUA USER\n\nAnda akan menambahkan ${amount} bonus limit ke ${totalUsers} user!\n\nApakah Anda yakin?\n\`\`\``,
            { 
                parse_mode: 'MarkdownV2',
                reply_markup: confirmKeyboard.reply_markup 
            }
        );
        
    } catch (error) {
        console.log('Error addlimitall:', error);
        await ctx.reply('```\n❌ GAGAL MEMPROSES PERINTAH!\n\nSilakan coba lagi.\n```', { parse_mode: 'MarkdownV2' });
    }
});

// Confirm addlimitall action
bot.action(/confirm_addlimitall_(\d+)/, async (ctx) => {
    await ctx.answerCbQuery();
    
    const amount = parseInt(ctx.match[1]);
    
    await ctx.editMessageText('```\n🌍 MENAMBAHKAN LIMIT KE SEMUA USER...\n\nMohon tunggu, proses mungkin memakan waktu beberapa saat.\n```', { 
        parse_mode: 'MarkdownV2' 
    });
    
    try {
        const result = await updateAllUsersBonusLimit(amount);
        const totalUsers = await getTotalUsers();
        const users = await getAllUsersWithInfo();
        
        await ctx.editMessageText(
            `\`\`\`\n✅ BERHASIL MENAMBAH LIMIT KE SEMUA USER!\n\n📊 Hasil:\n• Total user: ${totalUsers}\n• Bonus ditambahkan: ${amount} limit\n• User affected: ${result} user\n\nSemua user sekarang memiliki bonus limit tambahan!\n\`\`\``,
            { parse_mode: 'MarkdownV2' }
        );
        
        // Kirim notifikasi ke semua user
        let notifiedCount = 0;
        for (const user of users) {
            try {
                await ctx.telegram.sendMessage(
                    user.user_id,
                    `\`\`\`\n🎁 ANDA MENDAPATKAN BONUS LIMIT!\n\nOwner telah menambahkan ${amount} bonus limit untuk semua user!\n\nBonus limit Anda sekarang: ${user.bonus_limit + amount}\nTotal limit: ${user.daily_limit + user.bonus_limit + amount}\n\nSelamat bermain gacha!\n\`\`\``,
                    { parse_mode: 'MarkdownV2' }
                );
                notifiedCount++;
                
                // Delay untuk hindari rate limit
                await new Promise(resolve => setTimeout(resolve, 100));
            } catch (notifError) {
                console.log(`Gagal kirim notifikasi ke user ${user.user_id}:`, notifError.message);
            }
        }
        
        console.log(`Notifikasi berhasil dikirim ke ${notifiedCount} user`);
        
    } catch (error) {
        console.log('Error addlimitall process:', error);
        await ctx.editMessageText('```\n❌ GAGAL MENAMBAH LIMIT KE SEMUA USER!\n\nSilakan coba lagi.\n```', { parse_mode: 'MarkdownV2' });
    }
});

// Cancel addlimitall action
bot.action('cancel_addlimitall', async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.editMessageText('```\n❌ PENAMBAHAN LIMIT DIBATALKAN\n\nTidak ada limit yang ditambahkan.\n```', { parse_mode: 'MarkdownV2' });
});

// Add limit command (single user)
bot.command('addlimit', async (ctx) => {
    const args = ctx.message.text.split(' ');
    if (args.length < 3) {
        await ctx.reply('```\nFormat: /addlimit USER_ID JUMLAH\n\nContoh: /addlimit 123456789 5\n\nUser ID bisa didapatkan dari forward message atau /mystat user.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    const userId = parseInt(args[1]);
    const amount = parseInt(args[2]);
    
    if (isNaN(userId) || isNaN(amount) || amount <= 0) {
        await ctx.reply('```\n❌ FORMAT TIDAK VALID!\n\nPastikan User ID dan jumlah berupa angka positif.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    try {
        const user = await getUser(userId);
        if (!user) {
            await ctx.reply('```\n❌ USER TIDAK DITEMUKAN!\n\nPastikan User ID benar dan user sudah memulai bot.\n```', { parse_mode: 'MarkdownV2' });
            return;
        }
        
        const newBonusLimit = user.bonus_limit + amount;
        await updateUserLimit(userId, user.daily_limit, newBonusLimit);
        
        await ctx.reply(`\`\`\`\n✅ LIMIT BERHASIL DITAMBAHKAN!\n\nUser: ${user.first_name} (${userId})\nBonus ditambah: ${amount}\nBonus limit sekarang: ${newBonusLimit}\nTotal limit: ${user.daily_limit + newBonusLimit}\n\`\`\``, { parse_mode: 'MarkdownV2' });
        
        // Kirim notifikasi ke user
        try {
            await ctx.telegram.sendMessage(
                userId,
                `\`\`\`\n🎁 ANDA MENDAPATKAN BONUS LIMIT!\n\nOwner telah menambahkan ${amount} bonus limit untuk Anda!\n\nBonus limit sekarang: ${newBonusLimit}\nTotal limit: ${user.daily_limit + newBonusLimit}\n\nSelamat bermain gacha!\n\`\`\``,
                { parse_mode: 'MarkdownV2' }
            );
        } catch (notifError) {
            console.log('Gagal kirim notifikasi ke user:', notifError.message);
        }
        
    } catch (error) {
        console.log('Error add limit:', error);
        await ctx.reply('```\n❌ GAGAL MENAMBAH LIMIT!\n\nSilakan coba lagi.\n```', { parse_mode: 'MarkdownV2' });
    }
});

// Delete limit command  
bot.command('dellimit', async (ctx) => {
    const args = ctx.message.text.split(' ');
    if (args.length < 3) {
        await ctx.reply('```\nFormat: /dellimit USER_ID JUMLAH\n\nContoh: /dellimit 123456789 2\n\nUser ID bisa didapatkan dari forward message atau /mystat user.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    const userId = parseInt(args[1]);
    const amount = parseInt(args[2]);
    
    if (isNaN(userId) || isNaN(amount) || amount <= 0) {
        await ctx.reply('```\n❌ FORMAT TIDAK VALID!\n\nPastikan User ID dan jumlah berupa angka positif.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    try {
        const user = await getUser(userId);
        if (!user) {
            await ctx.reply('```\n❌ USER TIDAK DITEMUKAN!\n\nPastikan User ID benar dan user sudah memulai bot.\n```', { parse_mode: 'MarkdownV2' });
            return;
        }
        
        const newBonusLimit = Math.max(0, user.bonus_limit - amount);
        await updateUserLimit(userId, user.daily_limit, newBonusLimit);
        
        await ctx.reply(`\`\`\`\n✅ LIMIT BERHASIL DIKURANGI!\n\nUser: ${user.first_name} (${userId})\nBonus dikurangi: ${amount}\nBonus limit sekarang: ${newBonusLimit}\nTotal limit: ${user.daily_limit + newBonusLimit}\n\`\`\``, { parse_mode: 'MarkdownV2' });
        
    } catch (error) {
        console.log('Error delete limit:', error);
        await ctx.reply('```\n❌ GAGAL MENGURANGI LIMIT!\n\nSilakan coba lagi.\n```', { parse_mode: 'MarkdownV2' });
    }
});

// Reedem code command
bot.command('reedemcode', async (ctx) => {
    const args = ctx.message.text.split(' ');
    if (args.length < 2) {
        await ctx.reply('```\nFormat: /reedemcode KODE [JUMLAH_LIMIT]\n\nContoh: /reedemcode WELCOME2024 1\n\nJika jumlah limit tidak ditentukan, default adalah 1.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    const code = args[1].toUpperCase();
    const limitBonus = args[2] ? parseInt(args[2]) : 1;
    
    if (isNaN(limitBonus) || limitBonus <= 0) {
        await ctx.reply('```\n❌ JUMLAH LIMIT TIDAK VALID!\n\nGunakan angka positif untuk jumlah limit.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    try {
        // Cek jika kode sudah ada
        const existingCode = await new Promise((resolve, reject) => {
            db.get("SELECT * FROM redeem_codes WHERE code = ?", [code], (err, row) => {
                if (err) reject(err);
                resolve(row);
            });
        });
        
        if (existingCode) {
            await ctx.reply('```\n❌ KODE SUDAH ADA!\n\nGunakan kode yang berbeda.\n```', { parse_mode: 'MarkdownV2' });
            return;
        }
        
        // Buat kode baru
        await new Promise((resolve, reject) => {
            db.run("INSERT INTO redeem_codes (code, limit_bonus) VALUES (?, ?)", 
                   [code, limitBonus], function(err) {
                if (err) reject(err);
                resolve(this.lastID);
            });
        });
        
        await ctx.reply(`\`\`\`\n✅ KODE REDEEM BERHASIL DIBUAT!\n\nKode: ${code}\nBonus limit: ${limitBonus}\n\nGunakan dengan command: /claim ${code}\n\`\`\``, { parse_mode: 'MarkdownV2' });
        
    } catch (error) {
        console.log('Error create redeem code:', error);
        await ctx.reply('```\n❌ GAGAL MEMBUAT KODE REDEEM!\n\nSilakan coba lagi.\n```', { parse_mode: 'MarkdownV2' });
    }
});

// Backup command
bot.command('backup', async (ctx) => {
    try {
        const backupPath = `backup_${moment().format('YYYY-MM-DD_HH-mm-ss')}.db`;
        fs.copyFileSync(config.DATABASE_NAME, backupPath);
        
        await ctx.replyWithDocument(
            { source: backupPath },
            {
                caption: '```\n✅ BACKUP DATABASE BERHASIL!\n\nFile backup terlampir.\n```',
                parse_mode: 'MarkdownV2'
            }
        );
        
        // Hapus file backup lokal setelah dikirim
        fs.unlinkSync(backupPath);
        
    } catch (error) {
        console.log('Error backup:', error);
        await ctx.reply('```\n❌ GAGAL MEMBUAT BACKUP!\n\nSilakan coba lagi.\n```', { parse_mode: 'MarkdownV2' });
    }
});

// Add owner command
bot.command('addowner', async (ctx) => {
    const args = ctx.message.text.split(' ');
    if (args.length < 2) {
        await ctx.reply('```\nFormat: /addowner USER_ID\n\nContoh: /addowner 123456789\n\nUser ID bisa didapatkan dari forward message.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    const userId = parseInt(args[1]);
    
    if (isNaN(userId)) {
        await ctx.reply('```\n❌ USER ID TIDAK VALID!\n\nPastikan User ID berupa angka.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    try {
        // Dapatkan info user
        let userInfo;
        try {
            userInfo = await ctx.telegram.getChat(userId);
        } catch (error) {
            await ctx.reply('```\n❌ USER TIDAK DITEMUKAN!\n\nPastikan User ID benar dan bot sudah berinteraksi dengan user tersebut.\n```', { parse_mode: 'MarkdownV2' });
            return;
        }
        
        const result = await addOwner(
            userId, 
            userInfo.username || 'No username', 
            userInfo.first_name || 'No name',
            ctx.from.id
        );
        
        if (result === 0) {
            await ctx.reply('```\n❌ USER SUDAH MENJADI OWNER!\n\nUser ini sudah terdaftar sebagai owner.\n```', { parse_mode: 'MarkdownV2' });
            return;
        }
        
        await ctx.reply(`\`\`\`\n✅ OWNER BERHASIL DITAMBAHKAN!\n\nUser: ${userInfo.first_name} (${userId})\nUsername: ${userInfo.username || 'Tidak ada'}\n\nSekarang user ini memiliki akses owner commands.\n\`\`\``, { parse_mode: 'MarkdownV2' });
        
    } catch (error) {
        console.log('Error add owner:', error);
        await ctx.reply('```\n❌ GAGAL MENAMBAHKAN OWNER!\n\nSilakan coba lagi.\n```', { parse_mode: 'MarkdownV2' });
    }
});

// Delete owner command
bot.command('dellowner', async (ctx) => {
    const args = ctx.message.text.split(' ');
    if (args.length < 2) {
        await ctx.reply('```\nFormat: /dellowner USER_ID\n\nContoh: /dellowner 123456789\n\nGunakan /listowners untuk melihat daftar owner.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    const userId = parseInt(args[1]);
    
    if (isNaN(userId)) {
        await ctx.reply('```\n❌ USER ID TIDAK VALID!\n\nPastikan User ID berupa angka.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    if (userId === config.OWNER_ID) {
        await ctx.reply('```\n❌ TIDAK BISA MENGHAPUS DEVELOPER UTAMA!\n\nDeveloper utama tidak dapat dihapus.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    try {
        const result = await removeOwner(userId);
        
        if (result === 0) {
            await ctx.reply('```\n❌ USER BUKAN OWNER ATAU TIDAK DITEMUKAN!\n\nPastikan User ID benar.\n```', { parse_mode: 'MarkdownV2' });
            return;
        }
        
        await ctx.reply(`\`\`\`\n✅ OWNER BERHASIL DIHAPUS!\n\nUser ID: ${userId}\n\nUser ini tidak lagi memiliki akses owner commands.\n\`\`\``, { parse_mode: 'MarkdownV2' });
        
    } catch (error) {
        console.log('Error delete owner:', error);
        await ctx.reply('```\n❌ GAGAL MENGHAPUS OWNER!\n\nSilakan coba lagi.\n```', { parse_mode: 'MarkdownV2' });
    }
});

// List owners command
bot.command('listowners', async (ctx) => {
    try {
        const owners = await getAllOwners();
        
        let ownersText = `\`\`\`\n👥 DAFTAR OWNER BOT\n\nTotal: ${owners.length} owner\n\n`;
        
        owners.forEach((owner, index) => {
            const username = owner.username ? `@${owner.username}` : owner.first_name;
            const addedDate = moment(owner.added_at).format('DD/MM/YY');
            ownersText += `${index + 1}. ${username} (${owner.owner_id})\n   Ditambahkan: ${addedDate}\n\n`;
        });
        
        ownersText += `\n\`\`\``;
        
        await ctx.reply(ownersText, { parse_mode: 'MarkdownV2' });
        
    } catch (error) {
        console.log('Error list owners:', error);
        await ctx.reply('```\n❌ GAGAL MENDAPATKAN DAFTAR OWNER!\n\nSilakan coba lagi.\n```', { parse_mode: 'MarkdownV2' });
    }
});

// ================= SCRIPT MANAGEMENT COMMANDS =================

// Add script command
bot.command('addsc', async (ctx) => {
    if (!ctx.message.reply_to_message || !ctx.message.reply_to_message.document) {
        await ctx.reply('```\nFormat: /addsc [nama_file]\n\nReply pesan ini ke file document yang ingin diupload sebagai script.\n\nContoh: Reply /addsc script_lucu.js ke file document\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    const args = ctx.message.text.split(' ');
    const fileName = args.length >= 2 ? args.slice(1).join(' ') : ctx.message.reply_to_message.document.file_name;
    
    const document = ctx.message.reply_to_message.document;
    const fileId = document.file_id;
    const fileSize = document.file_size;
    const fileType = path.extname(fileName) || '.txt';
    
    try {
        await addScriptFile(fileName, fileType, fileId, fileSize, ctx.from.id);
        
        await ctx.reply(`\`\`\`\n✅ SCRIPT BERHASIL DIUPLOAD!\n\nNama: ${fileName}\nTipe: ${fileType}\nUkuran: ${(fileSize / 1024).toFixed(2)} KB\n\nScript sekarang tersedia untuk dibeli user.\n\`\`\``, { parse_mode: 'MarkdownV2' });
        
    } catch (error) {
        console.log('Error add script:', error);
        await ctx.reply('```\n❌ GAGAL MENGUPLOAD SCRIPT!\n\nSilakan coba lagi.\n```', { parse_mode: 'MarkdownV2' });
    }
});

// Buy script command
bot.command('buyscript', async (ctx) => {
    try {
        const scripts = await getScriptFiles();
        
        if (scripts.length === 0) {
            await ctx.reply('```\n❌ BELUM ADA SCRIPT YANG TERSEDIA!\n\nSilakan hubungi owner untuk informasi lebih lanjut.\n```', { parse_mode: 'MarkdownV2' });
            return;
        }
        
        let scriptList = `\`\`\`\n🛒 DAFTAR SCRIPT YANG TERSEDIA\n\n`;
        
        scripts.forEach((script, index) => {
            scriptList += `${index + 1}. ${script.file_name}\n   Tipe: ${script.file_type}\n   Ukuran: ${(script.file_size / 1024).toFixed(2)} KB\n   Upload: ${moment(script.uploaded_at).format('DD/MM/YY')}\n\n`;
        });
        
        scriptList += `\n💰 HARGA: 10K / script\n\n📞 UNTUK PEMBELIAN:\n1. Transfer 10K ke rekening berikut:\n   BCA: 123-456-7890 (A/N Developer)\n\n2. Kirim bukti transfer dengan command:\n   /beli NAMA_SCRIPT\n   (Reply bukti transfer dengan command ini)\n\nContoh: Reply /beli script_lucu.js ke foto bukti transfer\n\`\`\``;
        
        await ctx.replyWithPhoto(
            { url: config.QR_CODE_URL },
            {
                caption: scriptList,
                parse_mode: 'MarkdownV2'
            }
        );
        
    } catch (error) {
        console.log('Error buy script:', error);
        await ctx.reply('```\n❌ TERJADI ERROR!\n\nSilakan coba lagi beberapa saat.\n```', { parse_mode: 'MarkdownV2' });
    }
});

// Beli command (untuk proses pembelian)
bot.command('beli', async (ctx) => {
    const args = ctx.message.text.split(' ');
    if (args.length < 2) {
        await ctx.reply('```\nFormat: /beli NAMA_SCRIPT\n\nContoh: /beli script_lucu.js\n\nReply command ini ke bukti transfer yang sudah Anda kirim.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    if (!ctx.message.reply_to_message) {
        await ctx.reply('```\n❌ HARUS REPLY KE BUKTI TRANSFER!\n\nReply command /beli NAMA_SCRIPT ke foto bukti transfer Anda.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    const scriptName = args.slice(1).join(' ');
    const paymentProof = ctx.message.reply_to_message.photo ? 
        ctx.message.reply_to_message.photo[ctx.message.reply_to_message.photo.length - 1].file_id : 
        null;
    
    if (!paymentProof) {
        await ctx.reply('```\n❌ BUKTI TRANSFER HARUS BERUPA FOTO!\n\nKirim bukti transfer berupa foto dan reply command /beli ke foto tersebut.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    try {
        // Cek apakah script ada
        const scripts = await getScriptFiles();
        const script = scripts.find(s => s.file_name.toLowerCase() === scriptName.toLowerCase());
        
        if (!script) {
            await ctx.reply('```\n❌ SCRIPT TIDAK DITEMUKAN!\n\nGunakan /buyscript untuk melihat daftar script yang tersedia.\n```', { parse_mode: 'MarkdownV2' });
            return;
        }
        
        // Tambah purchase request
        const userName = ctx.from.username ? `@${ctx.from.username}` : ctx.from.first_name;
        await addPurchaseRequest(ctx.from.id, userName, paymentProof);
        
        await ctx.reply(`\`\`\`\n✅ PERMINTAAN PEMBELIAN DITERIMA!\n\nScript: ${scriptName}\nPembeli: ${userName}\n\nPermintaan Anda sedang diproses oleh owner. Mohon tunggu konfirmasi.\n\nAnda akan mendapat notifikasi ketika pembelian disetujui.\n\`\`\``, { parse_mode: 'MarkdownV2' });
        
        // Notify all owners
        const owners = await getAllOwners();
        for (const owner of owners) {
            try {
                await ctx.telegram.sendPhoto(
                    owner.owner_id,
                    paymentProof,
                    {
                        caption: `\`\`\`\n🛒 PERMINTAAN PEMBELIAN BARU!\n\nScript: ${scriptName}\nPembeli: ${userName} (${ctx.from.id})\n\nGunakan /approve ID untuk menyetujui\nGunakan /reject ID untuk menolak\n\nGunakan /pending untuk melihat daftar pending\n\`\`\``,
                        parse_mode: 'MarkdownV2'
                    }
                );
            } catch (notifError) {
                console.log(`Gagal kirim notifikasi ke owner ${owner.owner_id}:`, notifError.message);
            }
        }
        
    } catch (error) {
        console.log('Error beli script:', error);
        await ctx.reply('```\n❌ GAGAL MEMPROSES PEMBELIAN!\n\nSilakan coba lagi.\n```', { parse_mode: 'MarkdownV2' });
    }
});

// Pending purchases command (owner only)
bot.command('pending', async (ctx) => {
    try {
        const pendingPurchases = await getPendingPurchases();
        
        if (pendingPurchases.length === 0) {
            await ctx.reply('```\n✅ TIDAK ADA PERMINTAAN PEMBELIAN PENDING!\n\nSemua permintaan sudah diproses.\n```', { parse_mode: 'MarkdownV2' });
            return;
        }
        
        let pendingText = `\`\`\`\n📋 DAFTAR PEMBELIAN PENDING\n\nTotal: ${pendingPurchases.length} permintaan\n\n`;
        
        pendingPurchases.forEach((purchase, index) => {
            pendingText += `${index + 1}. ID: ${purchase.purchase_id}\n   User: ${purchase.user_name} (${purchase.user_id})\n   Tanggal: ${moment(purchase.created_at).format('DD/MM/YY HH:mm')}\n\n`;
        });
        
        pendingText += `\nUntuk approve: /approve ID\nUntuk reject: /reject ID\n\nContoh: /approve 1\n\`\`\``;
        
        await ctx.reply(pendingText, { parse_mode: 'MarkdownV2' });
        
    } catch (error) {
        console.log('Error pending purchases:', error);
        await ctx.reply('```\n❌ GAGAL MENDAPATKAN DATA PENDING!\n\nSilakan coba lagi.\n```', { parse_mode: 'MarkdownV2' });
    }
});

// Approve purchase command (owner only)
bot.command('approve', async (ctx) => {
    const args = ctx.message.text.split(' ');
    if (args.length < 2) {
        await ctx.reply('```\nFormat: /approve PURCHASE_ID\n\nContoh: /approve 1\n\nGunakan /pending untuk melihat daftar ID pembelian pending.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    const purchaseId = parseInt(args[1]);
    
    if (isNaN(purchaseId)) {
        await ctx.reply('```\n❌ PURCHASE ID TIDAK VALID!\n\nGunakan angka untuk Purchase ID.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    try {
        const purchase = await getPurchase(purchaseId);
        
        if (!purchase) {
            await ctx.reply('```\n❌ PURCHASE TIDAK DITEMUKAN!\n\nPastikan Purchase ID benar.\n```', { parse_mode: 'MarkdownV2' });
            return;
        }
        
        if (purchase.status !== 'pending') {
            await ctx.reply(`\`\`\`\n❌ PURCHASE SUDAH DIPROSES!\n\nStatus: ${purchase.status}\n\`\`\``, { parse_mode: 'MarkdownV2' });
            return;
        }
        
        // Update status menjadi approved
        await updatePurchaseStatus(purchaseId, 'approved', ctx.from.id);
        
        // Kirim script ke user
        const scripts = await getScriptFiles();
        const script = scripts[0]; // Kirim script pertama (bisa dikembangkan untuk pilih script tertentu)
        
        if (script) {
            try {
                await ctx.telegram.sendDocument(
                    purchase.user_id,
                    script.telegram_file_id,
                    {
                        caption: `\`\`\`\n✅ PEMBELIAN ANDA TELAH DISETUJUI!\n\nScript: ${script.file_name}\nTipe: ${script.file_type}\nUkuran: ${(script.file_size / 1024).toFixed(2)} KB\n\nTerima kasih telah membeli!\n\nJika ada masalah dengan script, hubungi owner.\n\`\`\``,
                        parse_mode: 'MarkdownV2'
                    }
                );
            } catch (sendError) {
                console.log('Gagal kirim script ke user:', sendError.message);
                await ctx.reply(`\`\`\`\n⚠️ BERHASIL APPROVE TAPI GAGAL KIRIM SCRIPT!\n\nUser: ${purchase.user_name} (${purchase.user_id})\nError: ${sendError.message}\n\nSilakan kirim manual script ke user.\n\`\`\``, { parse_mode: 'MarkdownV2' });
                return;
            }
        }
        
        await ctx.reply(`\`\`\`\n✅ PEMBELIAN BERHASIL DISETUJUI!\n\nID: ${purchaseId}\nUser: ${purchase.user_name} (${purchase.user_id})\nScript telah dikirim ke user.\n\`\`\``, { parse_mode: 'MarkdownV2' });
        
    } catch (error) {
        console.log('Error approve purchase:', error);
        await ctx.reply('```\n❌ GAGAL MENYETUJUI PEMBELIAN!\n\nSilakan coba lagi.\n```', { parse_mode: 'MarkdownV2' });
    }
});

// Reject purchase command (owner only)
bot.command('reject', async (ctx) => {
    const args = ctx.message.text.split(' ');
    if (args.length < 2) {
        await ctx.reply('```\nFormat: /reject PURCHASE_ID\n\nContoh: /reject 1\n\nGunakan /pending untuk melihat daftar ID pembelian pending.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    const purchaseId = parseInt(args[1]);
    
    if (isNaN(purchaseId)) {
        await ctx.reply('```\n❌ PURCHASE ID TIDAK VALID!\n\nGunakan angka untuk Purchase ID.\n```', { parse_mode: 'MarkdownV2' });
        return;
    }
    
    try {
        const purchase = await getPurchase(purchaseId);
        
        if (!purchase) {
            await ctx.reply('```\n❌ PURCHASE TIDAK DITEMUKAN!\n\nPastikan Purchase ID benar.\n```', { parse_mode: 'MarkdownV2' });
            return;
        }
        
        if (purchase.status !== 'pending') {
            await ctx.reply(`\`\`\`\n❌ PURCHASE SUDAH DIPROSES!\n\nStatus: ${purchase.status}\n\`\`\``, { parse_mode: 'MarkdownV2' });
            return;
        }
        
        // Update status menjadi rejected
        await updatePurchaseStatus(purchaseId, 'rejected');
        
        // Kirim notifikasi ke user
        try {
            await ctx.telegram.sendMessage(
                purchase.user_id,
                `\`\`\`\n❌ PEMBELIAN ANDA DITOLAK!\n\nID Pembelian: ${purchaseId}\n\nAlasan: Bukti transfer tidak valid atau masalah lainnya.\n\nSilakan hubungi owner untuk informasi lebih lanjut.\n\`\`\``,
                { parse_mode: 'MarkdownV2' }
            );
        } catch (notifError) {
            console.log('Gagal kirim notifikasi penolakan:', notifError.message);
        }
        
        await ctx.reply(`\`\`\`\n✅ PEMBELIAN BERHASIL DITOLAK!\n\nID: ${purchaseId}\nUser: ${purchase.user_name} (${purchase.user_id})\nUser telah diberi notifikasi penolakan.\n\`\`\``, { parse_mode: 'MarkdownV2' });
        
    } catch (error) {
        console.log('Error reject purchase:', error);
        await ctx.reply('```\n❌ GAGAL MENOLAK PEMBELIAN!\n\nSilakan coba lagi.\n```', { parse_mode: 'MarkdownV2' });
    }
});

// ================= GROUP MANAGEMENT =================

// Handle when bot added to group
bot.on('message', async (ctx) => {
    // Cek jika bot ditambahkan ke grup
    if (ctx.message.new_chat_members) {
        const newMembers = ctx.message.new_chat_members;
        const botInfo = await bot.telegram.getMe();
        
        for (const member of newMembers) {
            if (member.id === botInfo.id) {
                // Bot ditambahkan ke grup
                const groupId = ctx.chat.id;
                const groupName = ctx.chat.title;
                const addedBy = ctx.from.id;
                
                // Simpan group ke database
                db.run("INSERT OR REPLACE INTO groups (group_id, group_name, added_by) VALUES (?, ?, ?)", 
                       [groupId, groupName, addedBy]);
                
                // Beri bonus limit ke user yang menambahkan bot
                const user = await getUser(addedBy);
                if (user) {
                    const newBonusLimit = user.bonus_limit + 1;
                    await updateUserLimit(addedBy, user.daily_limit, newBonusLimit);
                    
                    // Kirim notifikasi ke user
                    try {
                        await ctx.telegram.sendMessage(
                            addedBy,
                            `\`\`\`\n🎁 BONUS LIMIT DAPATKAN!\n\nAnda mendapatkan 1 bonus limit karena menambahkan bot ke grup "${groupName}"!\n\nBonus limit sekarang: ${newBonusLimit}\nTotal limit: ${user.daily_limit + newBonusLimit}\n\`\`\``,
                            { parse_mode: 'MarkdownV2' }
                        );
                    } catch (notifError) {
                        console.log('Gagal kirim notifikasi bonus:', notifError.message);
                    }
                }
                
                await ctx.reply(
                    `\`\`\`\n🤖 TERIMA KASIH TELAH MENAMBAHKAN SAYA!\n\nSaya adalah bot gacha premium. Gunakan /gacha untuk mulai bermain!\n\nFitur:\n• Gacha random dengan berbagai rarity\n• Leaderboard dan statistik\n• System redeem code\n• Dan masih banyak lagi!\n\nGunakan /help untuk bantuan.\n\`\`\``,
                    { parse_mode: 'MarkdownV2' }
                );
                break;
            }
        }
    }
    
    // Cek jika ada user yang join via referral
    if (ctx.message.text && ctx.message.text.includes('/start')) {
        const startArgs = ctx.message.text.split(' ');
        if (startArgs.length > 1 && startArgs[1].startsWith('ref_')) {
            const referrerId = parseInt(startArgs[1].replace('ref_', ''));
            
            if (!isNaN(referrerId) && referrerId !== ctx.from.id) {
                // Beri bonus ke referrer
                const referrer = await getUser(referrerId);
                if (referrer) {
                    const newBonusLimit = referrer.bonus_limit + 1;
                    await updateUserLimit(referrerId, referrer.daily_limit, newBonusLimit);
                    
                    // Kirim notifikasi ke referrer
                    try {
                        await ctx.telegram.sendMessage(
                            referrerId,
                            `\`\`\`\n🎁 BONUS REFERRAL DAPATKAN!\n\nAnda mendapatkan 1 bonus limit karena mengajak teman bergabung!\n\nBonus limit sekarang: ${newBonusLimit}\nTotal limit: ${referrer.daily_limit + newBonusLimit}\n\nTerus ajak teman untuk dapat bonus lebih!\n\`\`\``,
                            { parse_mode: 'MarkdownV2' }
                        );
                    } catch (notifError) {
                        console.log('Gagal kirim notifikasi referral:', notifError.message);
                    }
                }
            }
        }
    }
});

// ================= ERROR HANDLING =================
bot.catch((err, ctx) => {
    console.log(`Error untuk update ${ctx.updateType}:`, err);
});

// ================= START BOT =================
async function startBot() {
    try {
        // Initialize database
        initDatabase();
        
        // Start bot
        await bot.launch();
        console.log('🤖 Bot started successfully!');
        
        // Enable graceful stop
        process.once('SIGINT', () => bot.stop('SIGINT'));
        process.once('SIGTERM', () => bot.stop('SIGTERM'));
        
    } catch (error) {
        console.log('Error starting bot:', error);
        process.exit(1);
    }
}

// Start the bot
startBot();