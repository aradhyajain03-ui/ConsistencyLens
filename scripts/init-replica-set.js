// Creates the three-member replica set used by every later experiment.
// Safe to run again: it leaves an already initialized replica set untouched.

const configuration = {
  _id: "rs0",
  members: [
    { _id: 0, host: "mongo1:27017", priority: 2 },
    { _id: 1, host: "mongo2:27017", priority: 1 },
    { _id: 2, host: "mongo3:27017", priority: 1 }
  ]
};

function pause(milliseconds) {
  sleep(milliseconds);
}

for (let attempt = 1; attempt <= 30; attempt += 1) {
  try {
    const status = rs.status();
    print(`Replica set already initialized; current set: ${status.set}`);
    quit(0);
  } catch (error) {
    try {
      const result = rs.initiate(configuration);
      printjson(result);
      print("Replica set initialization requested.");
      quit(0);
    } catch (initError) {
      print(`Attempt ${attempt}/30: waiting for MongoDB nodes... ${initError.message}`);
      pause(2000);
    }
  }
}

throw new Error("Replica set could not be initialized after 60 seconds.");
