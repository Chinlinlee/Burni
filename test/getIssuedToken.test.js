const { expect } = require("chai");
const Module = require("module");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

const SECRET = "test-secret";
const ADMIN = "admin";

// plugins/config.js is a git-ignored, per-deployment file, so serve a fixed one.
const originalLoad = Module._load;
const originalModel = mongoose.model;
let getIssuedToken;

function fakeTokenModel(docs) {
    const query = {
        limit: () => query,
        skip: () => query,
        sort: () => query,
        exec: async () => docs
    };
    return {
        find: () => query,
        countDocuments: async () => docs.length
    };
}

async function callController(docs) {
    mongoose.model = () => fakeTokenModel(docs);
    const res = {
        statusCode: 200,
        status(code) {
            this.statusCode = code;
            return this;
        },
        send(body) {
            this.body = body;
            return this;
        }
    };
    await getIssuedToken({ user: ADMIN, query: {} }, res);
    return res;
}

describe("test getIssuedToken controller", () => {
    before(() => {
        Module._load = function (request, parent, isMain) {
            if (request === "../../../../config") {
                return {
                    pluginsConfig: {
                        tokenAuth: {
                            admin: { username: ADMIN },
                            jwt: { secretKey: SECRET }
                        }
                    }
                };
            }
            return originalLoad.call(this, request, parent, isMain);
        };
        getIssuedToken = require("@root/plugins/tokenAuth/api/user/controller/getIssuedToken");
    });

    after(() => {
        Module._load = originalLoad;
        mongoose.model = originalModel;
    });

    it("lists an unexpired token as good", async () => {
        const token = jwt.sign({ sub: "alice" }, SECRET, { expiresIn: "1h" });
        const res = await callController([{ token, refresh_token: "r1" }]);

        expect(res.statusCode).to.equal(200);
        expect(res.body.tokenList).to.have.length(1);
        expect(res.body.tokenList[0]).to.include({
            status: true,
            message: "good",
            sub: "alice"
        });
    });

    it("lists an expired token as expired instead of failing with 500", async () => {
        const token = jwt.sign({ sub: "bob" }, SECRET, { expiresIn: -60 });
        const res = await callController([{ token, refresh_token: "r2" }]);

        expect(res.statusCode).to.equal(200);
        expect(res.body.total).to.equal(1);
        expect(res.body.tokenList[0]).to.include({
            status: false,
            message: "token expired",
            sub: "bob"
        });
    });

    it("lists expired and valid tokens together", async () => {
        const valid = jwt.sign({ sub: "alice" }, SECRET, { expiresIn: "1h" });
        const expired = jwt.sign({ sub: "bob" }, SECRET, { expiresIn: -60 });
        const res = await callController([
            { token: expired },
            { token: valid }
        ]);

        expect(res.statusCode).to.equal(200);
        expect(res.body.tokenList.map((t) => t.status)).to.deep.equal([
            false,
            true
        ]);
    });
});
