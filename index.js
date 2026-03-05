// =========================
// PROTECCIÓN GLOBAL ERRORES
// =========================
process.on("unhandledRejection", error => {
  console.error("Unhandled promise rejection:", error);
});

process.on("uncaughtException", error => {
  console.error("Uncaught exception:", error);
});

require("dotenv").config();

const {
  Client,
  GatewayIntentBits,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  SlashCommandBuilder,
  Events
} = require("discord.js");

const fs = require("fs");
const path = require("path");

const TOKEN = process.env.TOKEN;

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers]
});

// =========================
// SISTEMA RANKING PERSISTENTE
// =========================
const rankingPath = path.join(__dirname, "ranking.json");

let ranking = new Map();

if (fs.existsSync(rankingPath)) {
  const data = JSON.parse(fs.readFileSync(rankingPath));
  for (const guildId in data) {
    ranking.set(guildId, new Map(Object.entries(data[guildId])));
  }
}

function guardarRanking() {
  const objeto = {};
  for (const [guildId, mapa] of ranking.entries()) {
    objeto[guildId] = Object.fromEntries(mapa);
  }
  fs.writeFileSync(rankingPath, JSON.stringify(objeto, null, 2));
}

// Rondas activas
const rondas = new Map();

// =========================
// SISTEMA DETECCIÓN MACROS
// =========================
const sospechas = new Map();
const tiempoInicioRonda = new Map();

client.once("ready", async () => {
  console.log(`✅ Bot conectado como ${client.user.tag}`);

  const commands = [
    new SlashCommandBuilder()
      .setName("iniciar")
      .setDescription("Inicia una ronda de huevos"),

    new SlashCommandBuilder()
      .setName("ranking")
      .setDescription("Ver tus puntos en este servidor"),

    new SlashCommandBuilder()
      .setName("verranking")
      .setDescription("Ver ranking general del servidor")
  ].map(cmd => cmd.toJSON());

  await client.application.commands.set([]);
  await client.application.commands.set(commands);

  console.log("✅ Comandos registrados correctamente");
});

client.on(Events.InteractionCreate, async interaction => {

  if (interaction.isChatInputCommand()) {

    if (interaction.commandName === "iniciar") {

      const miembro = interaction.member;

      if (
        !miembro.permissions.has("Administrator") &&
        !miembro.permissions.has("ManageMessages")
      ) {
        return interaction.reply({
          content: "⛔ No tienes permiso para iniciar una ronda.",
          ephemeral: true
        });
      }

      const row = new ActionRowBuilder();

      for (let i = 1; i <= 5; i++) {
        row.addComponents(
          new ButtonBuilder()
            .setCustomId(`huevo_${i}_${Date.now()}`)
            .setLabel(`🥚 Huevo ${i}`)
            .setStyle(ButtonStyle.Primary)
        );
      }

      await interaction.reply({
        content: "🥚 ¡Elige uno de los 5 huevos!",
        components: [row]
      });

      const mensaje = await interaction.fetchReply();

      rondas.set(mensaje.id, {
        guildId: interaction.guildId,
        jugadores: new Set(),
        huevosTomados: new Set(),
        timeout: null
      });

      tiempoInicioRonda.set(mensaje.id, Date.now());

      const timeout = setTimeout(() => cerrarRonda(mensaje.id), 5 * 60 * 1000);
      rondas.get(mensaje.id).timeout = timeout;
    }

    if (interaction.commandName === "ranking") {

      const guildId = interaction.guildId;
      const userId = interaction.user.id;

      if (!ranking.has(guildId) || !ranking.get(guildId).has(userId)) {
        return interaction.reply({
          content: "📊 No tienes puntos en este servidor.",
          ephemeral: true
        });
      }

      const puntos = Number(ranking.get(guildId).get(userId));

      interaction.reply({
        content: `🏆 Tienes **${puntos} puntos** en este servidor.`,
        ephemeral: true
      });
    }

    if (interaction.commandName === "verranking") {

      const guildId = interaction.guildId;

      if (!ranking.has(guildId) || ranking.get(guildId).size === 0) {
        return interaction.reply("📊 No hay puntos registrados en este servidor.");
      }

      const rankingServidor = ranking.get(guildId);

      const ordenado = [...rankingServidor.entries()]
        .sort((a, b) => Number(b[1]) - Number(a[1]))
        .slice(0, 10);

      let texto = "🏆 **Ranking del servidor:**\n\n";

      ordenado.forEach((user, index) => {
        texto += `**${index + 1}.** <@${user[0]}> - ${user[1]} puntos\n`;
      });

      interaction.reply(texto);
    }
  }

  if (interaction.isButton()) {

    const mensajeID = interaction.message.id;

    if (!rondas.has(mensajeID)) {
      return interaction.reply({
        content: "❌ Esta ronda ya terminó.",
        ephemeral: true
      });
    }

    const ronda = rondas.get(mensajeID);

    // =========================
    // DETECCIÓN ANTI MACRO SEGURA
    // =========================
    if (tiempoInicioRonda.has(mensajeID)) {

      const tiempoReaccion = Date.now() - tiempoInicioRonda.get(mensajeID);

      if (tiempoReaccion < 300) {

        const userId = interaction.user.id;
        const actual = sospechas.get(userId) || 0;
        sospechas.set(userId, actual + 1);

        console.log(`⚠️ Sospecha: ${interaction.user.tag} en ${tiempoReaccion}ms`);

        try {
          const miembros = await interaction.guild.members.fetch();

          miembros.forEach(async miembro => {
            if (
              miembro.permissions.has("Administrator") ||
              miembro.permissions.has("ManageMessages")
            ) {
              try {
                await miembro.send(
                  `🚨 Posible uso de macro detectado\n\n` +
                  `👤 Usuario: ${interaction.user.tag}\n` +
                  `⏱ Tiempo: ${tiempoReaccion}ms\n` +
                  `📊 Sospechas acumuladas: ${sospechas.get(userId)}`
                );
              } catch {}
            }
          });

        } catch (error) {
          console.log("Error enviando alerta macro:", error.message);
        }
      }
    }

    if (ronda.jugadores.has(interaction.user.id)) {
      return interaction.reply({
        content: "❌ Ya elegiste un huevo en esta ronda.",
        ephemeral: true
      });
    }

    if (ronda.huevosTomados.has(interaction.customId)) {
      return interaction.reply({
        content: "❌ Ese huevo ya fue elegido.",
        ephemeral: true
      });
    }

    ronda.jugadores.add(interaction.user.id);
    ronda.huevosTomados.add(interaction.customId);

    const puntos = Math.floor(Math.random() * 100) + 1;

    if (!ranking.has(ronda.guildId)) {
      ranking.set(ronda.guildId, new Map());
    }

    const rankingServidor = ranking.get(ronda.guildId);
    const actual = Number(rankingServidor.get(interaction.user.id)) || 0;
    rankingServidor.set(interaction.user.id, actual + puntos);

    guardarRanking();

    const nuevaFila = new ActionRowBuilder();

    interaction.message.components[0].components.forEach(boton => {
      if (boton.customId === interaction.customId) {
        nuevaFila.addComponents(
          ButtonBuilder.from(boton).setDisabled(true)
        );
      } else {
        nuevaFila.addComponents(
          ButtonBuilder.from(boton)
        );
      }
    });

    await interaction.update({
      components: [nuevaFila]
    });

    await interaction.followUp({
      content: `🎉 ${interaction.user} ganó **${puntos} puntos**!`,
    });

    if (ronda.huevosTomados.size >= 5) {
      clearTimeout(ronda.timeout);
      cerrarRonda(mensajeID);
    }
  }
});

async function cerrarRonda(mensajeID) {
  if (!rondas.has(mensajeID)) return;
  rondas.delete(mensajeID);
  tiempoInicioRonda.delete(mensajeID);
}

client.login(process.env.TOKEN);