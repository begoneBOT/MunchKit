const words = `
apple peach plum grape lemon orange cherry melon
pear lime mango berry kiwi fig date olive
bread toast cake pie rice soup milk cheese
cream sugar honey salt pepper mint basil sage
red blue green gold black white pink gray
sun moon star sky cloud wind rain snow
fog mist ice frost storm thunder light shade
lake river sea ocean pond stream creek wave
hill peak rock sand stone cliff beach valley
tree pine oak maple leaf root seed branch
grass rose lily fern moss flower bush thorn
cat dog horse sheep goat pig cow duck
hen chick goose bird crow hawk eagle owl
bear wolf fox deer mouse hare lion tiger
zebra panda camel seal whale shark crab fish
bee ant fly moth worm snail frog snake
shoe boot sock hat coat shirt skirt belt
ring watch scarf glove bag dress cap pocket
hand foot head hair nose ear eye face
arm leg knee toe neck back skin smile
house door wall roof floor room gate yard
bed chair table desk lamp clock shelf couch
cup plate bowl spoon fork pot pan dish
book page pen pencil paper note card letter
boat ship train bus car truck plane bike
road path bridge town park school shop farm
walk run jump swim dance sing play laugh
read write draw paint build make bake cook
open close start stop turn move push pull
warm cold deep wide high low fast slow
soft hard sweet sour clean bright calm loud
spring summer fall winter day night noon dawn
`
  .trim()
  .split(/\s+/);

export function indexBelow(limit) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 256)
    throw RangeError("Invalid random range.");
  const byte = new Uint8Array(1);
  do {
    crypto.getRandomValues(byte);
  } while (byte[0] >= 256 - (256 % limit));
  return byte[0] % limit;
}

export function passphrase(count, separator, capitalize, digit) {
  if (!Number.isInteger(count) || count < 5 || count > 20) {
    throw new RangeError("Choose 5 to 20 words.");
  }
  if (typeof separator !== "string" || [...separator].length > 5) {
    throw new RangeError("Use up to 5 separator characters.");
  }
  const parts = Array.from(
    crypto.getRandomValues(new Uint8Array(count)),
    (i) => {
      const word = words[i];
      return capitalize ? word[0].toUpperCase() + word.slice(1) : word;
    },
  );
  if (digit) parts[indexBelow(count)] += indexBelow(10);
  return parts.join(separator);
}
