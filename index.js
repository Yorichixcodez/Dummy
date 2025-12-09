const { Client, GatewayIntentBits, Partials, EmbedBuilder } = require('discord.js');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.GuildMembers
  ],
  partials: [Partials.Channel, Partials.Message]
});

const OWNER_ID = process.env.OWNER_ID;
const PREFIX = '!';

const conversationHistory = new Map();
const processedMessages = new Set();

client.once('ready', () => {
  console.log(`Bot is online! Logged in as ${client.user.tag}`);
  console.log(`Owner ID set to: ${OWNER_ID}`);
});

client.on('messageCreate', async (message) => {
  // Handle partial messages
  if (message.partial) {
    try {
      await message.fetch();
    } catch (error) {
      console.error('Error fetching partial message:', error);
      return;
    }
  }

  if (message.author.bot) return;
  
  // Prevent duplicate processing
  if (processedMessages.has(message.id)) return;
  processedMessages.add(message.id);
  
  // Clean up old processed messages (keep last 100)
  if (processedMessages.size > 100) {
    const iterator = processedMessages.values();
    processedMessages.delete(iterator.next().value);
  }

  if (!message.guild) {
    if (message.author.id === OWNER_ID && message.content.startsWith(PREFIX)) {
      await handleOwnerCommand(message);
    } else {
      await handleIncomingDM(message);
    }
    return;
  }

  if (message.author.id === OWNER_ID && message.content.startsWith(PREFIX)) {
    await handleOwnerCommand(message);
  }
});

async function handleIncomingDM(message) {
  const userId = message.author.id;
  const username = message.author.username;
  const content = message.content;

  if (!conversationHistory.has(userId)) {
    conversationHistory.set(userId, []);
  }
  conversationHistory.get(userId).push({
    from: 'user',
    content: content,
    timestamp: new Date()
  });

  try {
    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setTitle('New DM Received')
      .setAuthor({ 
        name: `${username}`, 
        iconURL: message.author.displayAvatarURL() 
      })
      .addFields(
        { name: 'User ID', value: userId, inline: true },
        { name: 'Username', value: username, inline: true },
        { name: 'Message', value: content || '(No text content)' }
      )
      .setTimestamp()
      .setFooter({ text: `Reply with: !send ${userId} <message>` });

    if (message.attachments.size > 0) {
      const attachmentsList = message.attachments.map(a => a.url).join('\n');
      embed.addFields({ name: 'Attachments', value: attachmentsList });
    }

    const owner = await client.users.fetch(OWNER_ID);
    await owner.send({ embeds: [embed] });
    console.log(`Forwarded DM from ${username} (${userId}) to owner`);
  } catch (error) {
    console.error('Error forwarding message to owner:', error);
  }
}

async function handleOwnerCommand(message) {
  const args = message.content.slice(PREFIX.length).trim().split(/ +/);
  const command = args.shift().toLowerCase();

  if (command === 'send') {
    if (args.length < 2) {
      return message.reply('Usage: `!send <userId or username> <message>`');
    }

    const targetIdentifier = args.shift();
    const messageContent = args.join(' ');

    try {
      let targetUser = null;

      if (/^\d+$/.test(targetIdentifier)) {
        try {
          targetUser = await client.users.fetch(targetIdentifier);
        } catch (e) {
          console.log('Could not fetch by ID, trying username...');
        }
      }

      if (!targetUser) {
        const guilds = client.guilds.cache;
        for (const [, guild] of guilds) {
          try {
            const members = await guild.members.fetch();
            const foundMember = members.find(
              m => m.user.username.toLowerCase() === targetIdentifier.toLowerCase() ||
                   m.user.tag.toLowerCase() === targetIdentifier.toLowerCase()
            );
            if (foundMember) {
              targetUser = foundMember.user;
              break;
            }
          } catch (e) {
            continue;
          }
        }
      }

      if (!targetUser) {
        return message.reply(`Could not find user: \`${targetIdentifier}\`. Make sure they share a server with the bot or use their user ID.`);
      }

      await targetUser.send(messageContent);

      if (!conversationHistory.has(targetUser.id)) {
        conversationHistory.set(targetUser.id, []);
      }
      conversationHistory.get(targetUser.id).push({
        from: 'owner',
        content: messageContent,
        timestamp: new Date()
      });

      const confirmEmbed = new EmbedBuilder()
        .setColor(0x57F287)
        .setTitle('Message Sent')
        .addFields(
          { name: 'To', value: `${targetUser.username} (${targetUser.id})`, inline: true },
          { name: 'Message', value: messageContent }
        )
        .setTimestamp();

      await message.reply({ embeds: [confirmEmbed] });
      console.log(`Owner sent message to ${targetUser.username} (${targetUser.id})`);

    } catch (error) {
      console.error('Error sending message:', error);
      message.reply('Failed to send message. The user may have DMs disabled or has blocked the bot.');
    }
  }

  if (command === 'history') {
    if (args.length < 1) {
      return message.reply('Usage: `!history <userId or username>`');
    }

    const targetIdentifier = args[0];
    let targetUser = null;

    if (/^\d+$/.test(targetIdentifier)) {
      try {
        targetUser = await client.users.fetch(targetIdentifier);
      } catch (e) {
        console.log('Could not fetch by ID for history...');
      }
    }

    if (!targetUser) {
      const guilds = client.guilds.cache;
      for (const [, guild] of guilds) {
        try {
          const members = await guild.members.fetch();
          const foundMember = members.find(
            m => m.user.username.toLowerCase() === targetIdentifier.toLowerCase()
          );
          if (foundMember) {
            targetUser = foundMember.user;
            break;
          }
        } catch (e) {
          continue;
        }
      }
    }

    if (!targetUser) {
      return message.reply(`Could not find user: \`${targetIdentifier}\``);
    }

    const history = conversationHistory.get(targetUser.id);
    if (!history || history.length === 0) {
      return message.reply(`No conversation history with ${targetUser.username}`);
    }

    const historyText = history.slice(-10).map(msg => {
      const time = msg.timestamp.toLocaleTimeString();
      const sender = msg.from === 'owner' ? 'You' : targetUser.username;
      return `**[${time}] ${sender}:** ${msg.content}`;
    }).join('\n');

    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setTitle(`Conversation History with ${targetUser.username}`)
      .setDescription(historyText)
      .setFooter({ text: 'Showing last 10 messages' });

    await message.reply({ embeds: [embed] });
  }

  if (command === 'embed') {
    // Format: !embed <userId/username> <title> | <description> | <color> | <image_url>
    if (args.length < 2) {
      return message.reply('Usage: `!embed <userId/username> <title> | <description> | <color> | <image_url>`\nColor and image are optional.\nExample: `!embed john Welcome! | Thanks for joining us | #5865F2 | https://example.com/image.png`');
    }

    const targetIdentifier = args.shift();
    const embedContent = args.join(' ');
    const parts = embedContent.split('|').map(p => p.trim());

    if (parts.length < 2) {
      return message.reply('Please provide at least a title and description separated by `|`\nExample: `!embed john Welcome! | Thanks for joining us`');
    }

    const title = parts[0];
    const description = parts[1];
    const colorInput = parts[2] || '#5865F2';
    const color = parseInt(colorInput.replace('#', ''), 16) || 0x5865F2;
    const imageUrl = parts[3] || null;

    try {
      let targetUser = null;

      if (/^\d+$/.test(targetIdentifier)) {
        try {
          targetUser = await client.users.fetch(targetIdentifier);
        } catch (e) {
          console.log('Could not fetch by ID, trying username...');
        }
      }

      if (!targetUser) {
        const guilds = client.guilds.cache;
        for (const [, guild] of guilds) {
          try {
            const members = await guild.members.fetch();
            const foundMember = members.find(
              m => m.user.username.toLowerCase() === targetIdentifier.toLowerCase() ||
                   m.user.tag.toLowerCase() === targetIdentifier.toLowerCase()
            );
            if (foundMember) {
              targetUser = foundMember.user;
              break;
            }
          } catch (e) {
            continue;
          }
        }
      }

      if (!targetUser) {
        return message.reply(`Could not find user: \`${targetIdentifier}\``);
      }

      const userEmbed = new EmbedBuilder()
        .setColor(color)
        .setTitle(title)
        .setDescription(description)
        .setTimestamp();

      if (imageUrl) {
        userEmbed.setImage(imageUrl);
      }

      await targetUser.send({ embeds: [userEmbed] });

      if (!conversationHistory.has(targetUser.id)) {
        conversationHistory.set(targetUser.id, []);
      }
      conversationHistory.get(targetUser.id).push({
        from: 'owner',
        content: `[Embed] ${title}: ${description}`,
        timestamp: new Date()
      });

      const confirmEmbed = new EmbedBuilder()
        .setColor(0x57F287)
        .setTitle('Embed Sent')
        .addFields(
          { name: 'To', value: `${targetUser.username} (${targetUser.id})`, inline: true },
          { name: 'Title', value: title },
          { name: 'Description', value: description }
        )
        .setTimestamp();

      await message.reply({ embeds: [confirmEmbed] });
      console.log(`Owner sent embed to ${targetUser.username} (${targetUser.id})`);

    } catch (error) {
      console.error('Error sending embed:', error);
      message.reply('Failed to send embed. The user may have DMs disabled or has blocked the bot.');
    }
  }

  if (command === 'help') {
    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setTitle('Bot Commands')
      .setDescription('Available commands for the bot owner:')
      .addFields(
        { name: '!send <userId/username> <message>', value: 'Send a DM to a user by their ID or username' },
        { name: '!embed <userId/username> <title> | <description> | <color> | <image_url>', value: 'Send an embed DM with optional color and image' },
        { name: '!history <userId/username>', value: 'View conversation history with a user (last 10 messages)' },
        { name: '!help', value: 'Show this help message' }
      );

    await message.reply({ embeds: [embed] });
  }
}

if (!process.env.DISCORD_TOKEN) {
  console.error('ERROR: DISCORD_TOKEN environment variable is not set!');
  process.exit(1);
}

if (!OWNER_ID) {
  console.error('ERROR: OWNER_ID environment variable is not set!');
  process.exit(1);
}

client.login(process.env.DISCORD_TOKEN);
